import React,{useEffect,useState} from 'react';
import {AlertTriangle,Info,MapPin,CalendarClock,Umbrella,Sun,Droplets,Building2,ArrowUpRight,BellRing,X,ChevronRight,Shirt,Fan,CheckCircle2,ThermometerSun,Coffee,HeartHandshake} from 'lucide-react';
import {ViewportModal} from './Shared.jsx';
export const DEFAULT_REMINDERS=['Bring an umbrella for shade.','Apply sunscreen before going outdoors.','Carry drinking water and stay hydrated.','Go to the nearest cooling centre.','Wear lightweight, breathable clothing.','Bring a small portable fan when going outdoors.'];
const icons=new Map(DEFAULT_REMINDERS.map((text,i)=>[text,[Umbrella,Sun,Droplets,Building2,Shirt,Fan][i]]));
// Admin reminders remain plain strings in the existing API. Choose a display icon
// from the current text, so edits, new entries and reordering need no stored icon ID.
export function reminderIconForText(value){
  const text=String(value??'').normalize('NFKC').toLowerCase();
  const rules=[
    [/\bumbrellas?\b|\bpayung\b|雨伞|遮阳伞|遮陽傘/u,Umbrella],
    [/\bsun\s*(?:screen|block|cream)\b|\bspf\b|pelindung matahari|防晒|防曬/u,Sun],
    [/\bfans?\b|\bkipas\b|风扇|風扇/u,Fan],
    [/\b(?:clothing|clothes|shirts?|lightweight|breathable)\b|\bpakaian\b|衣服|衣物|透气|透氣/u,Shirt],
    [/\b(?:cooling|cool)\s+cent(?:re|er)s?\b|\bair[ -]condition(?:ed|ing)\b|pusat (?:penyejukan|pendinginan)|tempat sejuk|避暑|冷气|冷氣/u,Building2],
    [/\b(?:water|drink(?:ing)?|hydrat\w*)\b|\bminum\b|air (?:minum|minuman)|饮水|飲水|喝水|补水|補水/u,Droplets],
    [/\b(?:vulnerable|elderly|children|babies)\b|\bcheck on\b|warga emas|kanak-kanak|照顾|照顧|老人|儿童|兒童/u,HeartHandshake],
    [/\b(?:rest|breaks?|shade|shaded)\b|\brehat\b|tempat teduh|休息|阴凉|陰涼/u,Coffee],
  ];
  return rules.find(([pattern])=>pattern.test(text))?.[1]||CheckCircle2;
}
const NOTICE_SEEN_KEY='heatsafe.heat-alerts.notice-seen.v1';
let openedWithoutStorage=false;
// A successful explicit login starts a new notice cycle.
export function resetVisitNotice(){
  openedWithoutStorage=false;
  try{sessionStorage.removeItem(NOTICE_SEEN_KEY);}catch{}
}
// sessionStorage belongs to this browser tab and survives refresh/navigation.
// Claim once when an eligible user notice actually opens, not on every route.
function claimVisitNotice(){
  try{
    if(sessionStorage.getItem(NOTICE_SEEN_KEY))return false;
    sessionStorage.setItem(NOTICE_SEEN_KEY,'1');
  }catch{
    if(openedWithoutStorage)return false;
  }
  openedWithoutStorage=true;
  return true;
}
const time=value=>new Date(value).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true});
export const alertStart=a=>a.origin==='forecast'?(a.forecast_window_start||a.forecast_target_at||a.starts_at):a.starts_at;
export const alertEnd=a=>a.origin==='forecast'?(a.forecast_window_end||a.ends_at):a.ends_at;
export const alertWindow=a=>alertStart(a)?`${time(alertStart(a))}${alertEnd(a)?' – '+time(alertEnd(a)):''} MYT`:'Time window unavailable';
const chronological=alerts=>[...alerts].sort((a,b)=>(Date.parse(alertStart(a))||0)-(Date.parse(alertStart(b))||0)||String(a.id).localeCompare(String(b.id)));
export function predictedHeatIndex(alert){
  const valid=v=>v!=null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>=-100&&Number(v)<=100;
  if(valid(alert.forecast_peak_c))return Number(alert.forecast_peak_c);
  // Legacy records: read an explicitly labelled value, never a date or arbitrary number.
  const text=String(alert.description||'');
  const match=text.match(/\bPredicted\s+(?:Heat\s+Index|feels[- ]like(?:\s+temperature)?)\s*:\s*(-?\d+(?:\.\d+)?)\s*°?\s*C\b/i)
    ||text.match(/\bpredicted\s+peak\s+heat\s+index\s+(?:is|:)\s*(-?\d+(?:\.\d+)?)\s*°?\s*C\b/i);
  return match&&valid(match[1])?Number(match[1]):null;
}
export function AlertCard({alert,preview=false,statusLabel='',onFindCentre,automaticReminderIcons=false,showFindCentre=true}){
  const forecast=alert.origin==='forecast',Icon=alert.severity==='High'?AlertTriangle:Info;
  const items=Array.isArray(alert.reminders)&&alert.reminders.length>0?alert.reminders:DEFAULT_REMINDERS;
  const peak=predictedHeatIndex(alert);
  return <article className={'alertcard heat-advisory '+alert.severity}>
    <div className="ha-heading"><span className="ha-icon"><Icon size={29}/></span><div><div className="ha-eyebrow">HEATSAFE KL · {forecast?'FORECAST ADVISORY':'HEAT ADVISORY'}</div><h3>{forecast?`${alert.severity} Heat Risk Forecast`:alert.title||'Heat advisory'}</h3></div><div className="ha-badges">{statusLabel&&<span className="pill draft">{statusLabel}</span>}{preview&&<span className="pill draft">Preview</span>}</div></div>
    <div className="ha-subtitle"><span><MapPin size={19}/>{alert.affected_area||'Kuala Lumpur'}</span>{alertStart(alert)&&<span><CalendarClock size={19}/><span>{time(alertStart(alert))}{alertEnd(alert)?<> – <br className="ha-mobile-break"/>{time(alertEnd(alert))}</>:''} MYT</span></span>}</div>
    <div className="ha-prediction"><span className="ha-prediction-icon"><ThermometerSun size={29}/></span><span className="ha-prediction-label">Predicted Heat Index</span><strong>{peak==null?'Not available':<>{peak.toFixed(1)}<small>°C</small></>}</strong></div>
    <section className="ha-reminders" aria-label="Heat safety reminders"><h4>Reminders</h4><ol>{items.map((text,i)=>{const ReminderIcon=automaticReminderIcons?reminderIconForText(text):icons.get(text)||CheckCircle2;return <li key={i}><span className="ha-number">{i+1}</span><ReminderIcon size={23} aria-hidden="true"/><span>{text}</span></li>;})}</ol></section>
    {showFindCentre&&<div className="ha-bottom"><a href="#/centres" onClick={onFindCentre}>Find a cooling centre <ArrowUpRight size={17}/></a></div>}
  </article>;
}
export function UserAlertCards({alerts=[]}){
  if(!alerts.length)return null;
  const ordered=chronological(alerts), groups=new Map();
  ordered.forEach((a,i)=>{const items=Array.isArray(a.reminders)&&a.reminders.length?a.reminders:DEFAULT_REMINDERS;const key=JSON.stringify(items);if(!groups.has(key))groups.set(key,{items,windows:[]});groups.get(key).windows.push(i+1);});
  return <section className="user-alert-section ha-timeline" id="user-forecast-alerts" aria-label="Detailed forecast heat alerts"><header><small className="eyebrow">PLAN AHEAD</small><h2>Heat advisories</h2><p>Kuala Lumpur · Malaysia time · {ordered.length} forecast windows</p></header><div className="ha-timeline-list">{ordered.map((a,i)=>{const peak=predictedHeatIndex(a),start=alertStart(a),date=start?new Date(start):null;return <div className="ha-timeline-row" key={a.id}><div className="ha-date"><small>{date?date.toLocaleDateString('en-MY',{timeZone:'Asia/Kuala_Lumpur',month:'short'}):'—'}</small><strong>{date?date.toLocaleDateString('en-MY',{timeZone:'Asia/Kuala_Lumpur',day:'2-digit'}):'—'}</strong></div><article className={'ha-window '+a.severity}><div><b><Sun size={18}/> {a.origin==='forecast'?`${a.severity} heat risk`:a.title||'Heat advisory'}</b><small><CalendarClock size={15}/> {alertWindow(a)}</small><small>{a.affected_area||'Kuala Lumpur'} · Window {i+1}</small></div><div className="ha-window-peak"><strong>{peak===null?'N/A':peak.toFixed(1)+'°C'}</strong><small>Predicted peak</small></div></article></div>;})}</div>{[...groups.values()].map(({items,windows},i)=><section className="ha-essentials" key={i}><h3>Heat safety essentials</h3>{groups.size>1&&<p>For windows {windows.join(', ')}</p>}<div>{items.map((text,j)=>{const Icon=icons.get(text)||CheckCircle2;return <article key={j}><span className={'ha-tile-icon tone-'+j%6}><Icon size={23}/></span><span>{text}</span></article>;})}</div></section>)}<a className="ha-cool-link" href="#/centres"><MapPin size={20}/><span><b>Need somewhere cooler?</b><small>Explore verified cooling centres.</small></span><ArrowUpRight size={19}/></a></section>;
}
export default function AlertBanner({alerts=[],fullOnPage=false}){
  const [open,O]=useState(false);
  const hasAlerts=alerts.length>0;
  useEffect(()=>{if(hasAlerts&&claimVisitNotice())O(true);},[hasAlerts]);
  if(!alerts.length)return null;
  const top=[...alerts].sort((a,b)=>(b.severity==='High')-(a.severity==='High')||Date.parse(alertStart(a))-Date.parse(alertStart(b)))[0];
  function view(){const section=fullOnPage&&document.getElementById('user-forecast-alerts');if(section)section.scrollIntoView({behavior:'smooth',block:'start'});else O(true);}
  return <><section className={'heat-alert-notice '+top.severity} aria-label="Heat alert notice"><span className="han-icon"><BellRing size={23}/></span><div className="han-copy"><strong>{top.severity} heat risk forecast · {top.affected_area||'Kuala Lumpur'}</strong><span>{alertWindow(top)}</span></div><button type="button" onClick={view}>View {alerts.length>1?alerts.length+' alerts':'alert'}<ChevronRight size={17}/></button></section>
    {open&&<ViewportModal className="compact-heat-dialog" onClose={()=>O(false)} labelledBy="user-heat-alert-title">
      <CompactForecast alerts={alerts} top={top} onClose={()=>O(false)}/>
    </ViewportModal>}
  </>;
}

function CompactForecast({alerts,top,onClose}){
  const ordered=chronological(alerts);
  const peaks=ordered.map(predictedHeatIndex).filter(v=>v!==null);
  const peak=peaks.length?Math.max(...peaks):null;
  const groups=new Map();
  ordered.forEach((a,i)=>{
    const items=Array.isArray(a.reminders)&&a.reminders.length?a.reminders:DEFAULT_REMINDERS;
    const key=JSON.stringify(items);
    if(!groups.has(key))groups.set(key,{items,windows:[]});
    groups.get(key).windows.push(i+1);
  });
  const high=top.severity==='High';
  return <>
    <header className={'ch-hero '+(high?'ch-high':'ch-moderate')}>
      <button type="button" className="ch-close" aria-label="Close heat alerts" onClick={onClose}><X size={18}/></button>
      <small className="ch-kicker">HEATSAFE KL · FORECAST ADVISORY</small>
      <h2 id="user-heat-alert-title">Plan ahead. Stay cool.</h2>
      <div className="ch-location"><MapPin size={14}/>{[...new Set(ordered.map(a=>a.affected_area||'Kuala Lumpur'))].join(' · ')}</div>
      <div className="ch-peak"><div><strong>{peak===null?'Not available':`${peak.toFixed(1)}°C`}</strong><b>{top.severity} heat risk</b><small>Peak predicted heat index</small></div><svg className="ch-art" viewBox="0 0 112 90" aria-hidden="true"><circle cx="65" cy="38" r="35" fill="currentColor" opacity=".10"/><circle cx="65" cy="38" r="19" fill="currentColor" opacity=".45"/>{Array.from({length:8},(_,i)=>{const a=i*Math.PI/4;return <line key={i} x1={65+25*Math.cos(a)} y1={38+25*Math.sin(a)} x2={65+31*Math.cos(a)} y2={38+31*Math.sin(a)} stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>;})}<path d="M15 74 Q8 61 25 57 Q29 42 44 48 Q58 44 65 58 Q82 57 82 70 Q82 79 68 79 H27 Q19 79 15 74" fill="var(--ch-cloud)" stroke="currentColor" strokeOpacity=".3"/></svg></div>
    </header>
    <div className="ch-body"><div className="ch-section-title"><h3>Upcoming heat alerts</h3><small>{ordered.length} {ordered.length===1?'window':'windows'} · MYT</small></div>
      <div className="ch-windows">{ordered.map((a,i)=>{const value=predictedHeatIndex(a);return <article key={a.id} className={'ch-window '+(a.severity==='High'?'ch-high':'ch-moderate')}><span className="ch-clock"><CalendarClock size={18}/></span><div className="ch-window-copy"><b>Window {i+1} · {a.severity} risk</b><span>{alertWindow(a)}</span>{a.affected_area&&a.affected_area!==top.affected_area&&<span>{a.affected_area}</span>}</div><strong>{value===null?'N/A':`${value.toFixed(1)}°C`}</strong></article>;})}</div>
      {[...groups.values()].map(({items,windows},i)=><section key={i} className="ch-reminders"><h3>Stay safe in the heat</h3>{groups.size>1&&<small>For {windows.length===1?'window':'windows'} {windows.join(', ')}</small>}<div className="ch-tiles">{items.map((text,j)=>{const Icon=icons.get(text)||CheckCircle2;return <div className={'ch-tile ch-tone-'+(j%6)} key={j}><Icon size={19}/><span>{text}</span></div>;})}</div></section>)}
    </div><footer className="ch-footer"><a href="#/centres" onClick={onClose}>Find a cooling centre <ArrowUpRight size={15}/></a><button type="button" onClick={onClose}>Continue <ChevronRight size={16}/></button></footer>
  </>;
}
