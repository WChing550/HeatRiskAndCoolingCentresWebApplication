import React,{useEffect,useState} from 'react';
import {AlertTriangle,Info,MapPin,CalendarClock,Umbrella,Sun,Droplets,Building2,ArrowUpRight,BellRing,X,ChevronRight,Shirt,Fan,CheckCircle2,ThermometerSun} from 'lucide-react';
import {ViewportModal} from './Shared.jsx';
export const DEFAULT_REMINDERS=['Bring an umbrella for shade.','Apply sunscreen before going outdoors.','Carry drinking water and stay hydrated.','Go to the nearest cooling centre.','Wear lightweight, breathable clothing.','Bring a small portable fan when going outdoors.'];
const icons=new Map(DEFAULT_REMINDERS.map((text,i)=>[text,[Umbrella,Sun,Droplets,Building2,Shirt,Fan][i]]));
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
export function AlertCard({alert,preview=false,statusLabel='',onFindCentre}){
  const forecast=alert.origin==='forecast',Icon=alert.severity==='High'?AlertTriangle:Info;
  const items=Array.isArray(alert.reminders)&&alert.reminders.length>0?alert.reminders:DEFAULT_REMINDERS;
  const peak=predictedHeatIndex(alert);
  return <article className={'alertcard heat-advisory '+alert.severity}>
    <div className="ha-heading"><span className="ha-icon"><Icon size={29}/></span><div><div className="ha-eyebrow">HEATSAFE KL · {forecast?'FORECAST ADVISORY':'HEAT ADVISORY'}</div><h3>{forecast?`${alert.severity} Heat Risk Forecast`:alert.title||'Heat advisory'}</h3></div><div className="ha-badges">{statusLabel&&<span className="pill draft">{statusLabel}</span>}{preview&&<span className="pill draft">Preview</span>}</div></div>
    <div className="ha-subtitle"><span><MapPin size={19}/>{alert.affected_area||'Kuala Lumpur'}</span>{alertStart(alert)&&<span><CalendarClock size={19}/><span>{time(alertStart(alert))}{alertEnd(alert)?<> – <br className="ha-mobile-break"/>{time(alertEnd(alert))}</>:''} MYT</span></span>}</div>
    <div className="ha-prediction"><span className="ha-prediction-icon"><ThermometerSun size={29}/></span><span className="ha-prediction-label">Predicted Heat Index</span><strong>{peak==null?'Not available':<>{peak.toFixed(1)}<small>°C</small></>}</strong></div>
    <section className="ha-reminders" aria-label="Heat safety reminders"><h4>Reminders</h4><ol>{items.map((text,i)=>{const ReminderIcon=icons.get(text)||CheckCircle2;return <li key={i}><span className="ha-number">{i+1}</span><ReminderIcon size={23}/><span>{text}</span></li>;})}</ol></section>
    <div className="ha-bottom"><a href="#/centres" onClick={onFindCentre}>Find a cooling centre <ArrowUpRight size={17}/></a></div>
  </article>;
}
export function UserAlertCards({alerts=[]}){
  if(!alerts.length)return null;
  return <section className="user-alert-section" id="user-forecast-alerts" aria-label="Detailed forecast heat alerts"><header><small className="eyebrow">PLAN AHEAD</small><h2>Heat alerts for Kuala Lumpur</h2><p>Each card covers a separate forecast time window. All times are in MYT.</p></header><div className="alertbanner">{chronological(alerts).map((a,i)=><AlertCard key={a.id} alert={a} statusLabel={`Time window ${i+1} of ${alerts.length}`}/>)}</div></section>;
}
export default function AlertBanner({alerts=[],fullOnPage=false}){
  const [open,O]=useState(false);
  const hasAlerts=alerts.length>0;
  useEffect(()=>{if(hasAlerts&&claimVisitNotice())O(true);},[hasAlerts]);
  if(!alerts.length)return null;
  const top=[...alerts].sort((a,b)=>(b.severity==='High')-(a.severity==='High')||Date.parse(alertStart(a))-Date.parse(alertStart(b)))[0];
  function view(){const section=fullOnPage&&document.getElementById('user-forecast-alerts');if(section)section.scrollIntoView({behavior:'smooth',block:'start'});else O(true);}
  return <><section className={'heat-alert-notice '+top.severity} aria-label="Heat alert notice"><span className="han-icon"><BellRing size={23}/></span><div className="han-copy"><strong>{top.severity} heat risk forecast · {top.affected_area||'Kuala Lumpur'}</strong><span>{alertWindow(top)}</span></div><button type="button" onClick={view}>View {alerts.length>1?alerts.length+' alerts':'alert'}<ChevronRight size={17}/></button></section>
    {open&&<ViewportModal wide className="user-heat-alert-dialog" onClose={()=>O(false)} labelledBy="user-heat-alert-title">
      <header className="heat-alert-dialog-header"><div><small className="eyebrow">FORECAST HEAT ALERTS</small><h2 id="user-heat-alert-title">Heat alerts for Kuala Lumpur</h2><p>{alerts.length} forecast time {alerts.length===1?'window':'windows'} · All times in MYT</p></div><button type="button" className="iconbtn" aria-label="Close heat alerts" onClick={()=>O(false)}><X/></button></header>
      <div className="heat-alert-dialog-list" role="region" tabIndex={0} aria-label="Forecast alert time windows — scroll to read all alerts">{chronological(alerts).map((a,i)=><AlertCard key={a.id} alert={a} statusLabel={`Time window ${i+1} of ${alerts.length}`} onFindCentre={()=>O(false)}/>)}</div>
      <footer className="heat-alert-dialog-footer"><span>{alerts.length>1?'Scroll to read all forecast time windows.':'Check the forecast window and plan ahead.'}</span><button type="button" className="btn primary" onClick={()=>O(false)}>Continue to website</button></footer>
    </ViewportModal>}
  </>;
}
