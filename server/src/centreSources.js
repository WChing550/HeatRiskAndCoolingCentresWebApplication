import 'dotenv/config';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';

const error = (message,status=400) => Object.assign(new Error(message),{status});
export const tidy = (value,max=2000) => typeof value==='string' ? value.replace(/\s+/g,' ').trim().slice(0,max) : '';
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const DEFAULT_DOMAINS = ['dbkl.gov.my','pnm.gov.my','pavilion-kl.com','aeonmallmy.com','suriaklcc.com.my'];
export const trustedDomains = () => [...new Set([...DEFAULT_DOMAINS,...(process.env.VENUE_TRUSTED_DOMAINS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean)])];
const apiDomains = ['commons.wikimedia.org','www.wikidata.org'];
const onDomain = (host,domains) => domains.some(d=>host===d || host.endsWith('.'+d));
export const MAX_SOURCE_LINKS = 6;
export function parseSourceLinks(raw, previous = []) {
  const values=raw===undefined?previous:Array.isArray(raw)?raw:typeof raw==='string'?raw.split(/\r?\n/):null;
  if(!Array.isArray(values)||values.length>MAX_SOURCE_LINKS*2)throw error('Enter up to 6 HTTPS webpage links, one per line.');
  const links=[];
  for(const value of values){
    if(typeof value!=='string')throw error('Source links must be HTTPS webpage URLs.');
    const text=value.trim();if(!text)continue;
    let u;try{u=new URL(text);}catch{throw error('Enter a complete HTTPS webpage URL: '+text.slice(0,100));}
    const host=u.hostname.toLowerCase().replace(/^\[|\]$/g,'');
    if(text.length>2048||u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443'||net.isIP(host)||!host.includes('.')||/(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host))throw error('Source links must use HTTPS on public websites. Local/private addresses and sign-in credentials are not allowed.');
    u.hash='';if(!links.includes(u.href))links.push(u.href);
  }
  if(links.length>MAX_SOURCE_LINKS)throw error('Enter at most 6 source webpage links.');
  return links;
}
export function validateSourceURL(value,domains=trustedDomains()) {
  let url; try { url=new URL(value); } catch { throw error('Enter a complete HTTPS source URL.'); }
  if(url.protocol!=='https:' || url.username || url.password || (url.port && url.port!=='443') || net.isIP(url.hostname) ||
    !onDomain(url.hostname.toLowerCase(),domains)) throw error('Source must use HTTPS on a trusted official domain. Add a checked domain to VENUE_TRUSTED_DOMAINS first.');
  url.hash='';return url;
}
export function publicIP(address) {
  if(net.isIP(address)===4) {
    const [a,b]=address.split('.').map(Number);
    return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&[0,168].includes(b)||a===100&&b>=64&&b<=127||a===198&&[18,19].includes(b));
  }
  // Use globally routed unicast IPv6 only; rejects loopback, link-local, ULA and mapped IPv4.
  return net.isIP(address)===6 && /^[23]/i.test(address) && !/^2001:db8:/i.test(address);
}
export async function fetchPublic(value,{domains=trustedDomains(),redirects=0,lookup=dns.lookup,follow=true,maxBytes=2000000}={}) {
  if(redirects>3)throw error('Source redirected too many times.');
  const url=validateSourceURL(value,domains);
  const records=await lookup(url.hostname,{all:true,verbatim:true});
  if(!records.length || records.some(r=>!publicIP(r.address)))throw error('Source resolved to a non-public network address.');
  const record=records.find(r=>r.family===4)||records[0];
  return new Promise((resolve,reject)=>{
    const request=https.get(url,{agent:false,headers:{'User-Agent':'HeatSafeVenueBot/2.0 (FYP source link checks)','Accept':'text/html,application/json,text/plain,image/*','Accept-Encoding':'identity'},
      lookup:(_host,options,callback)=>options?.all?callback(null,[record]):callback(null,record.address,record.family)},response=>{
      if([301,302,303,307,308].includes(response.statusCode)){
        response.resume();
        if(!response.headers.location)return reject(error('Source returned a redirect without a destination.'));
        if(!follow)return resolve({url:url.href,status:response.statusCode,location:new URL(response.headers.location,url).href,text:'',contentType:''});
        fetchPublic(new URL(response.headers.location,url).href,{domains,redirects:redirects+1,lookup,follow,maxBytes}).then(resolve,reject);return;
      }
      let size=0;const chunks=[];
      response.on('data',data=>{size+=data.length;if(size>maxBytes){response.destroy(error('Resource exceeds the download limit.'));return;}chunks.push(data);});
      response.on('error',reject);
      response.on('end',()=>{const bytes=Buffer.concat(chunks);resolve({url:url.href,status:response.statusCode,contentType:response.headers['content-type']||'',bytes,text:bytes.toString('utf8')});});
    });
    request.setTimeout(20000,()=>request.destroy(error('Source request timed out.')));request.on('error',reject);
  });
}
export function robotsAllowed(text,pathname) {
  const groups=[];let agents=[],rules=[],inRules=false;
  const flush=()=>{if(agents.length)groups.push({agents,rules});agents=[];rules=[];inRules=false;};
  for(const raw of text.split(/\r?\n/)){
    const line=raw.replace(/#.*/,'').trim(),m=line.match(/^([\w-]+)\s*:\s*(.*)$/);if(!m)continue;
    const key=m[1].toLowerCase(),value=m[2].trim();
    if(key==='user-agent'){if(inRules)flush();agents.push(value.toLowerCase());}
    else if(['allow','disallow'].includes(key)&&agents.length){inRules=true;if(value)rules.push({allow:key==='allow',value});}
  }flush();
  const specific=groups.filter(g=>g.agents.some(a=>a!=='*'&&'heatsafevenuebot'.includes(a)));
  const applicable=specific.length?specific:groups.filter(g=>g.agents.includes('*'));
  const matches=applicable.flatMap(g=>g.rules).filter(r=>{
    const pattern=r.value.replace(/[.+?^{}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*');
    return new RegExp('^'+pattern).test(pathname);
  }).sort((a,b)=>b.value.length-a.value.length||Number(b.allow)-Number(a.allow));
  return !matches.length||matches[0].allow;
}
export async function fetchEvidence(url,fetcher=fetchPublic,robotsCache=new Map(),redirects=0,domains=trustedDomains()) {
  if(redirects>3)throw error('Source redirected too many times.');
  const parsed=validateSourceURL(url,domains),robotURL=parsed.origin+'/robots.txt';
  if(!robotsCache.has(parsed.origin)){
    const robot=await fetcher(robotURL,{domains});
    if(robot.status!==404&&robot.status!==410&&robot.status!==200)throw error('Could not confirm source crawl rules (robots.txt HTTP '+robot.status+').');
    robotsCache.set(parsed.origin,robot.status===200?robot.text:'');
  }
  if(!robotsAllowed(robotsCache.get(parsed.origin),parsed.pathname+parsed.search))throw error('The source robots.txt disallows this page.');
  const result=await fetcher(parsed.href,{follow:false,domains});
  if([301,302,303,307,308].includes(result.status))return fetchEvidence(result.location,fetcher,robotsCache,redirects+1,domains);
  if(result.status!==200)throw error('Source returned HTTP '+result.status);
  if(!/text\/html|application\/xhtml\+xml/i.test(result.contentType))throw error('The linked page is not supported HTML.');
  return {url:result.url,html:result.text,sha256:sha(result.text),fetched_at:new Date().toISOString()};
}

function stripMarkup(text){return tidy(String(text||'').replace(/<[^>]*>/g,' ').replace(/&(?:amp|quot|lt|gt|#39);/g,m=>({'&amp;':'&','&quot;':'"','&lt;':'<','&gt;':'>','&#39;':"'"}[m])),500);}
export async function apiJSON(url,fetcher=fetchPublic){const r=await fetcher(url,{domains:apiDomains});if(r.status!==200)throw error('Wikimedia API HTTP '+r.status);return JSON.parse(r.text);}
export async function licensedPhoto(sources,venue,fetcher=fetchPublic){
  const files=sources.map(s=>s.snapshot.wikimedia_commons).filter(v=>typeof v==='string'&&/^File:[^|<>]{1,250}\.(?:jpe?g|png|webp)$/i.test(v));
  for(const s of sources){
    const q=s.snapshot.wikidata;if(!/^Q\d+$/.test(q||''))continue;
    try{
      const data=await apiJSON('https://www.wikidata.org/wiki/Special:EntityData/'+q+'.json',fetcher),entity=data.entities?.[q];
      const coordinates=entity?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
      const image=entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if(coordinates&&Math.hypot((coordinates.latitude-Number(venue.latitude))*111000,(coordinates.longitude-Number(venue.longitude))*111000)<200&&typeof image==='string')files.push('File:'+image);
    }catch{} // Photo failure cannot turn missing eligibility evidence into a pass.
  }
  for(const file of [...new Set(files)].slice(0,3)){
    try{
      const params=new URLSearchParams({action:'query',format:'json',titles:file,prop:'imageinfo',iiprop:'url|extmetadata',iiurlwidth:'1000'});
      const data=await apiJSON('https://commons.wikimedia.org/w/api.php?'+params,fetcher);
      const info=Object.values(data.query?.pages||{})[0]?.imageinfo?.[0],meta=info?.extmetadata||{};
      const licence=stripMarkup(meta.LicenseShortName?.value),artist=stripMarkup(meta.Artist?.value),licenseURL=meta.LicenseUrl?.value;
      const image=info?.thumburl||info?.url;
      if(!/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(image||'')||!/^https:\/\/commons\.wikimedia\.org\/wiki\//.test(info?.descriptionurl||'')||!artist||! /^(CC BY(?:-SA)? [1-4]\.0|CC0(?: 1\.0)?|Public domain)$/i.test(licence))continue;
      if(!/^https?:\/\/creativecommons\.org\//.test(licenseURL||''))continue;
      return [{url:image,source_url:info.descriptionurl,author:artist,license:licence,license_url:licenseURL.replace(/^http:/,'https:'),
        evidence:'Linked OSM file or coordinate-matched Wikidata image. Photograph authenticity and current conditions are not AI-certified.'}];
    }catch{}
  }return [];
}

