import React from 'react';
import { Sun, ThermometerSun, Activity, MapPin, ClipboardList, Building2, Droplets, HeartPulse, ArrowUpRight } from 'lucide-react';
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
    <section className="ov-welcome ov-new-hero">
      <div><span className="ov-kicker"><MapPin size={15}/> Kuala Lumpur · Daily heat safety</span><h2>A cooler, safer day.</h2><p>Stay informed and explore your city with confidence.</p><div className="ov-hero-reading"><strong>{number(weather?.feels_like_c)}</strong><div><span>Feels like outdoors</span><b className={'ov-risk-label ov-'+tone}>{risk} {tone !== 'unknown' && 'heat risk'}</b></div></div><p>{advice}</p><small>{weather?.observed_at ? dt(weather.observed_at) : 'Reading unavailable'}</small><div className="ov-actions"><button className="ov-primary" onClick={()=>P('heat')}>View heat risk <ArrowUpRight size={17}/></button><button className="ov-secondary" onClick={()=>P('centres')}>Find cooling centres <MapPin size={17}/></button></div></div>
      <svg className="ov-skyline" viewBox="0 0 420 250" aria-hidden="true"><circle cx="300" cy="75" r="53" fill="#f6dca0"/><path d="M0 180 Q100 85 210 175 T420 150 V250 H0Z" fill="#c3d9ca"/><g fill="#86ad9b"><path d="M120 205V92h12V72h8V43h4v29h8v20h12v113z M174 205V92h12V72h8V43h4v29h8v20h12v113z"/><rect x="164" y="125" width="10" height="7"/><rect x="65" y="145" width="35" height="65" rx="3"/><rect x="250" y="130" width="40" height="80" rx="3"/><rect x="310" y="165" width="50" height="45" rx="3"/></g><path d="M0 210 Q100 170 210 218 T420 195 V250 H0Z" fill="#a4c6b3"/><path d="M0 238 Q120 205 240 240 T420 220 V250 H0Z" fill="#719e8b"/></svg>
    </section>
    {weatherError && <p className="ov-error" role="status">Weather could not be refreshed. {weather ? 'Showing the last available reading.' : 'Try the Heat risk page.'}</p>}
    <section><div className="ov-section-head"><div><h3>Explore your city</h3><p>Cooling resources and community updates.</p></div></div><div className="ov-metrics ov-new-metrics">{metrics.slice(2).map(({Icon,label,value,note,tone,action})=><button type="button" key={label} className={'ov-metric ov-'+tone} onClick={action}><span className="ov-metric-top"><span className="ov-icon"><Icon size={24}/></span><ArrowUpRight size={17}/></span><strong>{value}</strong><span className="ov-label">{label}</span><span className="ov-note">{note}</span><svg className="ov-resource-art" viewBox="0 0 220 120" aria-hidden="true">{tone==='cool'?<><g stroke="#fff" strokeWidth="9" fill="none" opacity=".8"><path d="M0 20L220 90 M0 95L220 15 M65 0L90 120 M150 0L170 120"/></g><g fill="#a5cbbf"><rect x="12" y="28" width="34" height="24" rx="5"/><rect x="105" y="10" width="29" height="28" rx="5"/></g>{[[53,38],[124,83],[179,25]].map(([x,y])=><g key={x} transform={`translate(${x} ${y})`}><path d="M0 20C-7 10-17 0-17-10a17 17 0 1 1 34 0C17 0 7 10 0 20Z" fill="#669bb9"/><circle cy="-10" r="6" fill="#fff"/></g>)}</>:<><rect x="24" y="9" width="126" height="61" rx="12" fill="#faf7fd"/><path d="M40 65v17l23-17" fill="#faf7fd"/><circle cx="45" cy="30" r="10" fill="#c6b5dc"/><path d="M63 24h64 M63 35h43 M39 51h89" stroke="#c6b5dc" strokeWidth="5" strokeLinecap="round"/><rect x="94" y="47" width="113" height="43" rx="12" fill="#bca9d6"/><path d="M180 85v15l-20-15" fill="#bca9d6"/>{[127,150,173].map(x=><circle key={x} cx={x} cy="69" r="5" fill="#f6f0fc"/>)}</>}</svg></button>)}</div></section>
    <button type="button" className="ov-trends-link" onClick={()=>P('trends')}><span className="ov-icon"><Activity size={26}/></span><span><b>Historical heat trends</b><small>Understand how heat conditions change over time.</small></span><svg className="ov-trend-art" viewBox="0 0 130 50" aria-hidden="true"><path d="M3 43L24 29L45 35L68 12L88 24L126 4" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/></svg><ArrowUpRight size={20}/></button>
    <section className="ov-panel ov-guide"><div className="ov-section-head"><h3>Stay safe in the heat</h3><button className="ov-link" onClick={()=>P('heat')}>Safety guidance <ArrowUpRight size={15}/></button></div><div className="ov-guide-tips">{[{Icon:Droplets,tone:'cool',title:'Stay hydrated',text:'Drink water regularly, even before you feel thirsty.'},{Icon:Sun,tone:'heat',title:'Take cooling breaks',text:'Rest indoors or in shaded, ventilated places.'},{Icon:HeartPulse,tone:'high',title:'Warning signs',text:'Confusion or fainting in the heat needs urgent medical attention.'}].map(({Icon,tone,title,text})=><article className={'ov-guide-tip ov-'+tone} key={title}><Icon size={25}/><h4>{title}</h4><p>{text}</p></article>)}</div></section>
    <section className="ov-panel"><div className="ov-section-head"><div><h3>Find a cooler place</h3><p>Explore verified cooling centres in Kuala Lumpur</p></div><button className="ov-link" onClick={()=>P('centres')}>View all centres <ArrowUpRight size={15}/></button></div>{verified.length ? <div className="ov-centres">{verified.slice(0,4).map(c=><article key={c.id} className="ov-centre"><div className="ov-centre-photo">{c.image_url ? <img src={asset(c.image_url)} alt="" loading="lazy" onError={e=>{e.currentTarget.hidden=true;}}/> : null}<Building2 size={30}/></div><div><b>{c.name}</b><p>{c.address}</p></div></article>)}</div>:<Empty title="No verified locations available" text="Check the cooling centres page for updates."/>}</section>
  </div>;
}
