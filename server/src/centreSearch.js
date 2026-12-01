import {fetchPublic} from './centreSources.js';

const cache=new Map();
const decode=s=>s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
export function usableWebURL(value){
  try{const u=new URL(value);if(u.protocol==='http:')u.protocol='https:';
    if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')return null;
    if(['google.com','bing.com','duckduckgo.com','facebook.com','instagram.com','tiktok.com','pinterest.com'].some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))return null;
    u.hash='';return u.href;
  }catch{return null;}
}
export async function discoverWebSources(venue,{fetcher=fetchPublic}={}){
  const address=venue.address&&!/not provided|not available|not collected/i.test(venue.address)?venue.address:'Kuala Lumpur';
  const query=[venue.name,address,'opening hours contact'].filter(Boolean).join(' ').slice(0,350),key=query.toLowerCase();
  if(cache.has(key)&&cache.get(key).until>Date.now())return cache.get(key).value;
  const urls=[],errors=[];const add=value=>{const url=usableWebURL(value);if(url&&!urls.includes(url))urls.push(url);};
  if(process.env.VENUE_SEARCH_API_KEY){
    try{const url='https://api.search.brave.com/res/v1/web/search?'+new URLSearchParams({q:query,count:'6'});
      // The optional provider uses its documented API; the secret never enters reports.
      const response=await fetch(url,{headers:{'X-Subscription-Token':process.env.VENUE_SEARCH_API_KEY,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('Search API HTTP '+response.status);const data=await response.json();for(const item of data.web?.results||[])add(item.url);
    }catch(e){errors.push(e.message);}
  }
  if(!urls.length){
    try{const url='https://html.duckduckgo.com/html/?'+new URLSearchParams({q:query});const response=await fetcher(url,{domains:['duckduckgo.com']});
      if(response.status!==200||/anomaly|captcha|bots use DuckDuckGo/i.test(response.text))throw Error('Public web search is temporarily unavailable');
      for(const m of response.text.matchAll(/href=["']([^"']+)["']/g)){const href=decode(m[1]);try{const parsed=new URL(href,'https://duckduckgo.com');add(parsed.searchParams.get('uddg')||href);}catch{}}
    }catch(e){errors.push(e.message);}
  }
  if(!urls.length){
    try{const response=await fetcher('https://www.bing.com/search?'+new URLSearchParams({q:query,format:'rss'}),{domains:['bing.com']});
      if(response.status!==200)throw Error('Secondary search HTTP '+response.status);
      for(const item of response.text.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>[\s\S]*?<\/item>/g))add(decode(item[1]));
    }catch(e){errors.push(e.message);}
  }
  const words=(venue.name||'').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
  const terms=words.filter(w=>!['kuala','lumpur','malaysia','the','centre','center'].includes(w));
  const score=url=>{let plain=url;try{plain=decodeURIComponent(url);}catch{}return terms.reduce((n,w)=>n+Number(plain.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'').includes(w)),0);};
  urls.sort((a,b)=>score(b)-score(a));
  const value={urls:urls.slice(0,6),errors};cache.set(key,{until:Date.now()+(urls.length?6*3600000:10*60000),value});
  if(cache.size>1500)cache.delete(cache.keys().next().value);
  return value;
}
