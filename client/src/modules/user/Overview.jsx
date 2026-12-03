import React from 'react';
import { Sun, ThermometerSun, Activity, MapPin, ClipboardList, Building2, Droplets, HeartPulse, ArrowUpRight, ShieldCheck } from 'lucide-react';
import './overview.css';

const number = v => v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(1) + '°C';
const guidance = {
  low: ['Low', 'Stay hydrated and use sensible precautions.'],
  moderate: ['Moderate', 'Take shade breaks and limit strenuous outdoor activity.'],
  high: ['High', 'Reduce heat exposure and move to a cooler place.'],
  unknown: ['Unavailable', 'Check the heat risk page for updated conditions.'],
};
export default function Overview({ ctx }) {
  const { weather, weatherError, centres, stats, P, dt, asset, user, AM, Empty } = ctx;
  const rawRisk = String(weather?.risk_level || '').toLowerCase();
  const tone = ['low','moderate','high'].find(key => rawRisk === key || rawRisk.startsWith(key + ' ')) || 'unknown';
  const [risk, advice] = guidance[tone];
  const verified = centres.filter(c => c.verified);
  const openCommunity = () => user ? P('community') : AM('login');
  const metrics = [
    {Icon:ThermometerSun,label:'Heat index',value:number(weather?.feels_like_c),note:'How hot it feels outdoors',tone:'heat',action:()=>P('heat')},
    {Icon:Activity,label:'Current heat risk',value:risk,note:advice,tone,action:()=>P('heat')},
    {Icon:MapPin,label:'Verified cooling centres',value:stats == null && !centres.length ? '—' : verified.length,note:'Find a cooler place in KL',tone:'cool',action:()=>P('centres')},
    {Icon:ClipboardList,label:'Published reports',value:stats?.publishedReports ?? stats?.approvedReports ?? '—',note:'Reports visible to the community',tone:'community',action:openCommunity},
  ];
  return <div className="hs-overview">
    <section className="ov-welcome">
      <div><span className="ov-kicker"><MapPin size={15}/> Kuala Lumpur · Heat safety</span><h2>Stay cool. Stay safe.</h2><p>Check how hot it feels, find cooling centres and stay informed about local heat conditions.</p><div className="ov-actions"><button className="ov-primary" onClick={()=>P('heat')}>Check heat risk <ArrowUpRight size={17}/></button><button className="ov-secondary" onClick={()=>P('centres')}>Find cooling centres <MapPin size={17}/></button></div></div>
      <div className="ov-weather-art" aria-hidden="true"><Sun size={104} strokeWidth={1.2}/></div>
    </section>
    <section aria-labelledby="ov-today"><div className="ov-section-head"><div><h3 id="ov-today">Current conditions at a glance</h3><p>Weather and community resources in Kuala Lumpur</p></div><small>{weather?.observed_at ? 'Weather reading: '+dt(weather.observed_at) : 'Weather reading unavailable'}</small></div>
      {weatherError && <p className="ov-error" role="status">Weather could not be refreshed. {weather ? 'Showing the last available reading.' : 'Try the Heat risk page.'}</p>}
      <div className="ov-metrics">{metrics.map(({Icon,label,value,note,tone,action})=><button type="button" key={label} className={'ov-metric ov-'+tone} onClick={action}><span className="ov-metric-top"><span className="ov-icon"><Icon size={21}/></span><ArrowUpRight size={16}/></span><span className="ov-label">{label}</span><strong>{value}</strong><span className="ov-note">{note}</span></button>)}</div>
      {weather && <p className="ov-context">Air temperature: <b>{number(weather.temperature_c)}</b> · {weather.weather_description || 'Weather conditions unavailable'}. Heat index describes how hot the air feels, rather than air temperature alone.</p>}
    </section>
    <div className="ov-columns"><section className="ov-panel"><h3>Understand heat conditions</h3><p className="ov-context">Check current conditions and upcoming forecasts, or explore recorded heat patterns from previous days.</p><div className="ov-safety"><button className="ov-secondary" onClick={()=>P('heat')}>Current heat & forecast <ArrowUpRight size={15}/></button><button className="ov-secondary" onClick={()=>P('trends')}>Historical heat trends <ArrowUpRight size={15}/></button></div></section>
    <section className="ov-panel"><div className="ov-section-head"><div><h3>Stay safe in the heat</h3><p>Simple actions you can take</p></div><ShieldCheck size={24}/></div><div className="ov-safety">{[{Icon:Droplets,tone:'cool',title:'Stay hydrated',text:'Drink water regularly, even before you feel thirsty.'},{Icon:Sun,tone:'heat',title:'Take cooling breaks',text:'Rest indoors or in shaded, ventilated places.'},{Icon:HeartPulse,tone:'high',title:'Know the warning signs',text:'Confusion or fainting in the heat needs urgent medical attention.'}].map(({Icon,tone,title,text})=><div className={'ov-tip ov-'+tone} key={title}><span className="ov-icon"><Icon size={22}/></span><div><b>{title}</b><p>{text}</p></div></div>)}</div><button className="ov-link" onClick={()=>P('heat')}>Explore heat guidance <ArrowUpRight size={15}/></button></section></div>
    <section className="ov-panel"><div className="ov-section-head"><div><h3>Find a cooler place</h3><p>Explore verified cooling centres in Kuala Lumpur</p></div><button className="ov-link" onClick={()=>P('centres')}>View all centres <ArrowUpRight size={15}/></button></div>{verified.length ? <div className="ov-centres">{verified.slice(0,4).map(c=><article key={c.id} className="ov-centre"><div className="ov-centre-photo">{c.image_url ? <img src={asset(c.image_url)} alt="" loading="lazy" onError={e=>{e.currentTarget.hidden=true;}}/> : null}<Building2 size={30}/></div><div><b>{c.name}</b><p>{c.address}</p></div></article>)}</div>:<Empty title="No verified locations available" text="Check the cooling centres page for updates."/>}</section>
  </div>;
}
