import React,{useEffect,useState} from 'react';
import {Line,Bar} from 'react-chartjs-2';
import {api} from '../../lib/api.js';
import './heat-pages.css';
const levels=['Low','Moderate','High'];
const colors=['#35a57a','#e5a13a','#dc5a4f'];
const fmt=v=>v==null?'—':Number(v).toFixed(1)+'°C';
const day=v=>new Date(v).toLocaleDateString('en-MY',{day:'numeric',month:'short',timeZone:'Asia/Kuala_Lumpur'});
export default function HeatTrends(){
 const [days,setDays]=useState(7),[data,setData]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setData(null);setError('');api('/weather/history?days='+days,{signal:c.signal}).then(r=>{if(!c.signal.aborted)setData(r.rows||[])}).catch(e=>{if(!c.signal.aborted)setError(e.message)});return()=>c.abort()},[days,retry]);
 const rows=data||[], count=rows.reduce((a,r)=>a+Number(r.readings||0),0), avg=count?rows.reduce((a,r)=>a+Number(r.avg_feels_like)*Number(r.readings),0)/count:null;
 const peak=rows.filter(r=>r.max_feels_like!=null).reduce((a,r)=>!a||Number(r.max_feels_like)>Number(a.max_feels_like)?r:a,null);
 const hasRisk=rows.length>0&&rows.every(r=>r.low!=null&&r.moderate!=null&&r.high!=null);
 const counts=levels.map(l=>rows.reduce((a,r)=>a+Number(r[l.toLowerCase()]||0),0));
 const options={responsive:true,maintainAspectRatio:false,animation:false,scales:{x:{grid:{display:false}},y:{title:{display:true,text:'Heat index (°C)'},grid:{color:'rgba(130,145,155,.2)'}}},plugins:{legend:{position:'bottom'}}};
 return <div className="hs-heat-pages hp-trends"><section className="hp-panel hp-intro"><div><h2>Historical heat patterns</h2><p>Understand past conditions using recorded weather readings, not future forecasts.</p></div><div className="hp-period" role="group" aria-label="Historical period">{[7,14,30].map(n=><button key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>Last {n} days</button>)}</div></section>
 {error?<section className="hp-panel" role="alert">Unable to load heat records. <button onClick={()=>setRetry(v=>v+1)}>Try again</button></section>:!data?<p role="status">Loading heat records…</p>:!count?<section className="hp-panel">No recorded heat readings in this period.</section>:<>
 <div className="hp-metrics">{[['Average heat index',fmt(avg),'Across recorded readings (approx.)','moderate'],['Highest heat index',fmt(peak?.max_feels_like),peak?day(peak.day):'','high'],['Recorded days',rows.length,'Days with available data','low'],['Weather readings',count,'Number of recorded observations','cool']].map(([label,value,note,tone])=><article className={'hp-metric '+tone} key={label}><b>{label}</b><strong>{value}</strong><small>{note}</small></article>)}</div>
 <section className="hp-panel"><h3>Daily heat index</h3><p>Compare average and highest recorded heat index each day.</p><div className="hp-chart"><Line data={{labels:rows.map(r=>day(r.day)),datasets:[{label:'Daily average',data:rows.map(r=>r.avg_feels_like),borderColor:'#d47732',pointRadius:3,tension:0},{label:'Daily maximum',data:rows.map(r=>r.max_feels_like),borderColor:'#dc5a4f',borderDash:[5,4],pointRadius:3,tension:0}]}} options={options}/></div><p>Daily averages may hide short periods of intense heat. Only dates with recorded data are shown; lines connect available dates.</p><details><summary>View daily readings</summary><div className="hp-table"><table><thead><tr><th>Date</th><th>Average</th><th>Maximum</th><th>Readings</th></tr></thead><tbody>{rows.map(r=><tr key={r.day}><td>{day(r.day)}</td><td>{fmt(r.avg_feels_like)}</td><td>{fmt(r.max_feels_like)}</td><td>{r.readings}</td></tr>)}</tbody></table></div></details></section>
 {hasRisk&&<section className="hp-panel"><h3>Risk distribution</h3><p>How frequently each risk level was recorded in the selected period.</p><div className="hp-chart"><Bar data={{labels:levels,datasets:[{label:'Weather readings',data:counts,backgroundColor:colors,borderRadius:6}]}} options={{...options,plugins:{legend:{display:false}},scales:{...options.scales,y:{beginAtZero:true,title:{display:true,text:'Number of readings'},ticks:{precision:0}}}}}/></div><div className="hp-metrics risk-counts">{levels.map((l,i)=><article key={l} className={'hp-metric '+l.toLowerCase()}><b>{l} risk</b><strong>{Math.round(100*counts[i]/count)}%</strong><small>{counts[i]} readings</small></article>)}</div><p>Percentages describe recorded observations, not the percentage of days or hours.</p></section>}
 <p className="hp-explain">Historical data reflects available system observations. Missing readings do not mean low heat risk. Dates use Malaysia time.</p></>}
 </div>;
}
