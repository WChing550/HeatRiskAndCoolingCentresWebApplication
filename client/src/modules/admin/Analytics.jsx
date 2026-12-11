import React,{useEffect,useState} from 'react';
import {api} from '../../lib/api.js';
import {Line,Bar} from 'react-chartjs-2';
import {Activity,ClipboardList,Building2,Users,Download,Printer,RefreshCw,ArrowUpRight,BarChart3,MessageSquare} from 'lucide-react';
import './analytics-print.css';

// Shared view helpers used by Analytics and AdminOverview.
export const formatTime=value=>value?new Date(value).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:true})+' MYT':'Not available';
export const valueText=(value,suffix='')=>value==null?'—':Number(value).toLocaleString('en-MY')+suffix;
export const percent=(part,total)=>total?Math.round(part/total*100):0;

export function useInsights(days=30){
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;const controller=new AbortController();
    setLoading(true);setError('');
    api('/admin/insights?days='+days,{signal:controller.signal}).then(result=>{if(active)setData(result);})
      .catch(e=>{if(active&&e.name!=='AbortError')setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;controller.abort();};
  },[days,revision]);
  return {data,error,loading,reload:()=>setRevision(v=>v+1)};
}

export function InsightMetric({icon:Icon,label,value,note,tone='teal',onClick}){
  const Tag=onClick?'button':'article';
  return <Tag className={'insight-metric tone-'+tone} {...(onClick?{type:'button',onClick}: {})}>
    <div><span className="insight-icon"><Icon size={21}/></span>{onClick&&<ArrowUpRight size={17}/>}</div>
    <span className="insight-metric-label">{label}</span><strong>{valueText(value)}</strong><small>{note}</small>
  </Tag>;
}

export function InsightPanel({title,subtitle,children,className=''}){
  return <section className={'insight-panel '+className}><header><h3>{title}</h3></header>{children}</section>;
}

export function InsightLoadState({error,loading,reload}){
  return <div className="insight-load" role={error?'alert':'status'}><h3>{error?'Insights could not be loaded':'Loading your city insights…'}</h3><p>{error||'Bringing together the latest system records.'}</p>{error&&<button type="button" className="btn secondary" disabled={loading} onClick={reload}><RefreshCw size={16}/>Try again</button>}</div>;
}

export function Distribution({rows,total}){
  return <div className="insight-distribution">{rows.map(({label,count,tone='teal'})=><div key={label} className={'distribution-row tone-'+tone}><div><span><i/>{label}</span><b>{valueText(count)} <small>{percent(count,total)}%</small></b></div><div className="distribution-track"><span style={{width:percent(count,total)+'%'}}/></div></div>)}</div>;
}

export function QueueLinks({data,P}){
  const actions=[
    ['reports','Review requests',data.reports.review_backlog,'Reports awaiting an administrator decision'],
    ['centres','Centre checks need attention',data.queue.attention,'Complete missing details or review failed checks'],
    ['support','Open support problems',data.support.open_problems,'Investigate unresolved app problems'],
    ['users','Accounts with a warning',data.accounts.warned,'Active members with 15–19 rejected or removed reports'],
  ];
  return <div className="insight-actions">{actions.map(([page,label,count,note])=><button key={page} type="button" onClick={()=>P(page)}><span><strong>{label}</strong></span><b>{count}</b><ArrowUpRight size={18}/></button>)}</div>;
}


export function AdminSkyline(){
  return <svg viewBox="0 0 320 195" aria-hidden="true" focusable="false">
    <defs><linearGradient id="admin-city-wash" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#d9e9df"/><stop offset="1" stopColor="#e7efe5"/></linearGradient></defs>
    <path d="M31 157C6 118 56 79 98 82C127 20 192 35 217 76C277 69 307 112 287 159Z" fill="url(#admin-city-wash)"/>
    <circle cx="243" cy="43" r="29" fill="#edc679"/>
    <g stroke="#d5b46a" strokeWidth="1.5" strokeLinecap="round"><path d="M243 5V1M243 85V81M204 43H200M286 43H282M215 16L211 12M273 72L277 76M215 72L211 76M273 16L277 12"/></g>
    <path d="M22 174H302" stroke="#a4beaa" strokeWidth="2" strokeLinecap="round"/>
    <g fill="#b8cebd"><rect x="42" y="118" width="35" height="55" rx="3"/><rect x="227" y="113" width="32" height="60" rx="3"/><rect x="267" y="133" width="20" height="40" rx="2"/></g>
    <g fill="#81aa92"><path d="M98 173V63H106V46H112V29H115V46H121V63H129V173Z"/><path d="M155 173V63H163V46H169V29H172V46H178V63H186V173Z"/><rect x="129" y="96" width="26" height="7" rx="2"/></g>
    <g stroke="#e9f2e9" strokeWidth="2">{[75,86,97,108,119,130,141,152,163].map(y=><path key={y} d={`M104 ${y}h19 M161 ${y}h19`}/>)}</g>
    <g fill="#b8cba0"><ellipse cx="20" cy="152" rx="12" ry="19"/><ellipse cx="207" cy="154" rx="13" ry="20"/></g><path d="M20 174V153M207 174V156" stroke="#6a9073" strokeWidth="2"/>
    <path d="M53 185H185" stroke="#d8c38e" strokeWidth="2" strokeDasharray="6 7" strokeLinecap="round"/>
    <circle cx="194" cy="185" r="3" fill="#ca9252"/>
  </svg>;
}


const DAY=86400000;
const statuses=[['published','Published','teal'],['under_review','Under review','amber'],['removed','Removed','slate'],['rejected','Rejected','rose'],['unpublished','Unpublished','blue']];
const shortDay=day=>new Date(day+'T00:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short'});
function dates(data){
  const today=new Date(data.generatedAt).toLocaleDateString('en-CA',{timeZone:data.timezone});
  const end=Date.parse(today+'T00:00:00Z');
  return Array.from({length:data.days},(_,i)=>new Date(end-(data.days-1-i)*DAY).toISOString().slice(0,10));
}
function Plot({type='line',data,label,integer=false}){
  const Chart=type==='line'?Line:Bar;
  const options={responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom',labels:{usePointStyle:true,padding:18,font:{size:12}}}},scales:{x:{grid:{display:false},ticks:{maxTicksLimit:9,maxRotation:0}},y:{beginAtZero:integer,ticks:integer?{precision:0}:{},grid:{color:'#a7b9b529'}}}};
  return <><div className="insight-chart no-print"><Chart data={data} options={options} role="img" aria-label={label}/></div><div className="analytics-print-chart print-only" aria-hidden="true"><Chart data={data} options={{...options,responsive:false,animation:false,devicePixelRatio:2}} width={650} height={210}/></div></>;
}
const csvCell=value=>'"'+String(value??'').replace(/^(?=[=+@\-])/u,"'").replaceAll('"','""')+'"';

async function printAnalytics(data){
  const title=document.title;
  document.title=`HeatSafe KL - Analytics - Last ${data.days} days`;
  try{await document.fonts?.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));window.print();}
  finally{document.title=title;}
}

function PdfChart({type='line',data,label}){
  const Chart=type==='bar'?Bar:Line;
  const options={responsive:false,animation:false,devicePixelRatio:2,
    plugins:{legend:{position:'bottom',labels:{boxWidth:10,padding:9,font:{size:10}}}},
    scales:{x:{grid:{display:false},ticks:{maxTicksLimit:8,maxRotation:0,font:{size:9}}},y:{beginAtZero:type==='bar',ticks:{maxTicksLimit:5,font:{size:9}},grid:{color:'#e2e9ed'}}}
  };
  return <div className="ap-chart"><Chart data={data} width={690} height={178} role="img" aria-label={label} options={options}/></div>;
}

function AnalyticsPdf({data:d,reportChart,weatherChart}){
  const footer=n=><footer className="ap-footer"><span>HeatSafe KL / Administrator analytics</span><span>{n} / 2</span></footer>;
  const metric=(label,value,tone='mint')=><div className={'ap-metric '+tone} key={label}><span>{label}</span><strong>{value}</strong></div>;
  const bars=(rows,total)=><div className="ap-bars">{rows.map(([label,count,tone])=><div className={'ap-bar '+tone} key={label}><div><span>{label}</span><b>{valueText(count)} <small>{percent(count,total)}%</small></b></div><i><span style={{width:percent(count,total)+'%'}}/></i></div>)}</div>;
  return <div className="analytics-export" aria-hidden="true">
    <section className="ap-page"><header className="ap-header"><div><span className="ap-brand">HEATSAFE KL</span><h1>City operations</h1></div><div><b>Last {d.days} days</b><span>{formatTime(d.generatedAt)}</span></div></header>
      <h2 className="ap-label">Current platform snapshot</h2><div className="ap-metrics">{metric('Published centres',valueText(d.centres.published))}{metric('Review backlog',valueText(d.reports.review_backlog),'peach')}{metric('Active members',valueText(d.accounts.active),'blue')}{metric('Open support',valueText(d.support.open_problems),'lilac')}</div>
      <div className="ap-columns"><section className="ap-panel"><h2>Cooling centre readiness</h2>{bars([['Published',d.centres.published,'mint'],['Not published',d.centres.unpublished,'slate']],d.centres.total)}<div className="ap-inline"><span>No purchase needed <b>{d.centres.no_purchase}</b></span><span>Purchase expected <b>{d.centres.purchase_expected}</b></span></div></section><section className="ap-panel"><h2>AI verification workload</h2>{bars([['Checking',d.queue.checking,'blue'],['Queued',d.queue.queued,'lilac'],['Completed',d.queue.completed,'mint'],['Needs attention',d.queue.attention,'peach']],d.centres.total)}</section></div>
      <h2 className="ap-label">Community activity / selected period</h2><section className="ap-panel"><div className="ap-panel-head"><h2>Report submissions</h2><b>{d.reports.total} submitted</b></div><PdfChart type="bar" data={reportChart} label="Daily submitted and currently published reports"/></section>
      <div className="ap-columns"><section className="ap-panel"><h2>Report outcomes</h2>{bars(statuses.filter(([key])=>key!=='unpublished').map(([key,label,tone])=>[label,d.reports[key],{teal:'mint',amber:'lilac',slate:'slate',rose:'rose'}[tone]]),d.reports.total)}</section><section className="ap-panel"><h2>Membership and support</h2><dl className="ap-list">{[['New members',d.accounts.new_members],['Support received',d.support.received],['Support resolved',d.support.resolved],['Active account warnings',d.accounts.warned]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{valueText(value)}</dd></div>)}</dl></section></div>
      <section className="ap-panel ap-areas"><h2>Published reports by area</h2>{d.areas.length?<table><thead><tr><th>Area</th><th>Reports</th><th>Cooling centre issues</th></tr></thead><tbody>{d.areas.map(r=><tr key={r.area}><td>{r.area}</td><td>{r.reports}</td><td>{r.cooling_issues}</td></tr>)}</tbody></table>:<p>No published reports in this period.</p>}</section>{footer(1)}
    </section>
    <section className="ap-page ap-heat-page"><header className="ap-header"><div><span className="ap-brand">HEATSAFE KL</span><h1>Heat conditions</h1></div><div><b>Last {d.days} days</b><span>Kuala Lumpur / MYT</span></div></header>
      <div className="ap-metrics">{metric('Average heat index',valueText(d.weather.average,'°C'),'blue')}{metric('Peak heat index',valueText(d.weather.peak,'°C'),'peach')}{metric('Saved readings',valueText(d.weather.readings),'slate')}{metric('Forecast peak / next 24h',valueText(d.forecast.next24.peak,'°C'),'lilac')}</div>
      <section className="ap-panel"><h2>Daily average and peak heat index</h2>{d.weather.readings?<PdfChart data={weatherChart} label="Daily average and peak heat index in degrees Celsius"/>:<p>No weather readings recorded in this period.</p>}</section>
      <div className="ap-forecast"><span>Next 24 hours</span><b>{d.forecast.next24.moderate} moderate risk hours</b><b>{d.forecast.next24.high} high risk hours</b><span>{d.forecast.next24.hours} forecast hours available</span></div>
      <section className="ap-panel ap-readings"><div className="ap-panel-head"><h2>Daily weather records</h2><span>MYT calendar dates</span></div>{d.daily.length?<table><thead><tr><th>Date</th><th>Average °C</th><th>Peak °C</th><th>Readings</th></tr></thead><tbody>{d.daily.map(r=><tr key={r.day}><td>{shortDay(r.day)}</td><td>{r.average??'—'}</td><td>{r.peak??'—'}</td><td>{r.readings}</td></tr>)}</tbody></table>:<p>No readings recorded.</p>}</section>{footer(2)}
    </section>
  </div>;
}

function exportCsv(d){
  const rows=[['HeatSafe KL operational analytics'],['Selected period (MYT calendar days)',d.days],['Generated',formatTime(d.generatedAt)],[],['Current snapshot','Count'],['Published centres',d.centres.published],['Unpublished centres',d.centres.unpublished],['No purchase needed (published)',d.centres.no_purchase],['Purchase expected (published)',d.centres.purchase_expected],['AI checking',d.queue.checking],['AI queued',d.queue.queued],['AI needs attention',d.queue.attention],['Review backlog (all dates)',d.reports.review_backlog],['Active members',d.accounts.active],['Members warned at 15–19',d.accounts.warned],['Deactivated members',d.accounts.deactivated],['Open support problems',d.support.open_problems],[],['Reports submitted in selected period','Current status count'],...statuses.map(([key,label])=>[label,d.reports[key]]),['Total submitted',d.reports.total],['Flag-removed',d.reports.flag_removed],[],['Daily report submissions (MYT)','Submitted','Currently published','Currently rejected or removed'],...dates(d).map(day=>{const r=d.reportDaily.find(x=>x.day===day);return [day,r?.submitted||0,r?.published||0,r?.excluded||0];}),[],['Daily recorded weather (MYT)','Average heat index °C','Peak heat index °C','Readings'],...d.daily.map(r=>[r.day,r.average,r.peak,r.readings]),[],['Upcoming saved forecast (MYT)','Predicted heat index °C','Risk'],...d.forecast.points.map(r=>[formatTime(r.target_at),r.feels_like_c,r.risk_level])];
  const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=`heatsafe-insights-${d.days}d.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function Analytics({ctx}){
  const [days,setDays]=useState(30);
  const {data,error,loading,reload}=useInsights(days);
  if(!ctx.isAdmin||ctx.page!=='trends')return null;
  const current=data?.days===days&&!loading&&!error;
  const d=data;
  const dateLabels=d?dates(d):[];
  const reportChart=d?{labels:dateLabels.map(shortDay),datasets:[{label:'Submitted',data:dateLabels.map(day=>d.reportDaily.find(x=>x.day===day)?.submitted||0),backgroundColor:'#278375',borderRadius:4},{label:'Currently published',data:dateLabels.map(day=>d.reportDaily.find(x=>x.day===day)?.published||0),backgroundColor:'#95c6b3',borderRadius:4}]}:null;
  const weatherChart=d?{labels:dateLabels.map(shortDay),datasets:[{label:'Average heat index °C',data:dateLabels.map(day=>d.daily.find(x=>x.day===day)?.average??null),borderColor:'#278375',backgroundColor:'#27837514',fill:true,tension:.3,pointRadius:2},{label:'Peak heat index °C',data:dateLabels.map(day=>d.daily.find(x=>x.day===day)?.peak??null),borderColor:'#c88c44',borderDash:[4,4],tension:.3,pointRadius:2}]}:null;
  return <section className="admin-workspace analytics-report insights-page" aria-busy={loading}><div className="analytics-screen">
    <header className="insight-hero"><div><span className="insight-eyebrow"><BarChart3 size={16}/> THE BIGGER PICTURE</span><h2>City insights.<br/><em>Purposeful decisions.</em></h2></div><div className="insight-hero-visual"><AdminSkyline/></div><div className="insight-hero-stamp"><span>YOUR VIEW</span><strong>{days}<small>days of activity</small></strong><span>KUALA LUMPUR · MYT</span></div></header>
    <div className="insight-toolbar no-print"><label>Activity period<select aria-label="Analysis period" value={days} onChange={e=>setDays(Number(e.target.value))}>{[7,14,30].map(n=><option key={n} value={n}>Last {n} days</option>)}</select></label><span>{loading?'Updating insights…':d?'Updated '+formatTime(d.generatedAt):'Kuala Lumpur · MYT'}</span><div><button type="button" className="btn secondary" disabled={loading} onClick={reload} aria-label="Refresh analytics"><RefreshCw size={16}/></button><button type="button" className="btn secondary" disabled={!current} onClick={()=>exportCsv(d)}><Download size={16}/>CSV</button><button type="button" className="btn secondary" disabled={!current} onClick={()=>printAnalytics(d)}><Printer size={16}/>PDF</button></div></div>

    {error&&<p className="insight-error" role="alert">{error}<button type="button" onClick={reload}>Try again</button></p>}
    {!d?<InsightLoadState error={error} loading={loading} reload={reload}/>:<>
      <div className="insight-section-heading"><div><h3>Right now, across your platform</h3></div></div>
      <div className="insight-metrics"><InsightMetric icon={Building2} label="Published cooling centres" value={d.centres.published} note={`${d.centres.unpublished} not published`} onClick={()=>ctx.P('centres')}/><InsightMetric icon={ClipboardList} label="Review requests waiting" value={d.reports.review_backlog} note="All dates · administrator decision needed" tone="amber" onClick={()=>ctx.P('reports')}/><InsightMetric icon={Users} label="Active community members" value={d.accounts.active} note={`${d.accounts.warned} warned · ${d.accounts.deactivated} deactivated`} tone="blue" onClick={()=>ctx.P('users')}/><InsightMetric icon={MessageSquare} label="Open support problems" value={d.support.open_problems} note={`${d.support.new} new messages · ${d.support.in_progress} in progress`} tone="rose" onClick={()=>ctx.P('support')}/></div>
      <div className="insight-grid"><InsightPanel title="Cooling spaces ready to discover" subtitle="Published centres by purchase category">
        <div className="insight-big-number">{d.centres.published}<span>of {d.centres.total} centres published</span></div><Distribution total={d.centres.total} rows={[{label:'Published',count:d.centres.published},{label:'Not published',count:d.centres.unpublished,tone:'slate'}]}/><div className="insight-pair"><div><strong>{d.centres.no_purchase}</strong><span>No purchase needed</span></div><div><strong>{d.centres.purchase_expected}</strong><span>Purchase expected</span></div></div>
      </InsightPanel><InsightPanel title="AI verification workload" subtitle="Current check queue · separate from publication status"><Distribution total={d.centres.total} rows={[{label:'Checking',count:d.queue.checking,tone:'blue'},{label:'Queued',count:d.queue.queued,tone:'slate'},{label:'Completed',count:d.queue.completed},{label:'Needs attention',count:d.queue.attention,tone:'amber'}]}/><button type="button" className="insight-text-button" onClick={()=>ctx.P('centres')}>Open cooling centres <ArrowUpRight size={16}/></button></InsightPanel></div>
      <div className="insight-section-heading"><div><h3>Community activity · last {d.days} days</h3></div></div>
      <div className="insight-grid"><InsightPanel title="Report submissions" subtitle={`${d.reports.total} submitted · ${d.reports.total?percent(d.reports.published,d.reports.total)+'% currently published':'no submissions in this period'}`}>
        <Plot type="bar" integer data={reportChart} label="Daily report submissions and current published counts"/>
      </InsightPanel><InsightPanel title="Where those reports stand" subtitle="Current outcome of this period’s submissions"><Distribution total={d.reports.total} rows={statuses.filter(([key])=>key!=='unpublished').map(([key,label,tone])=>({label,count:d.reports[key],tone}))}/></InsightPanel></div>
      <div className="insight-grid"><InsightPanel title="Where published concerns were reported" subtitle="Top reported areas · reports submitted in this period">
        {d.areas.length?<div className="insight-area-list">{d.areas.map((r,i)=><div key={r.area}><span>{String(i+1).padStart(2,'0')}</span><div><strong>{r.area}</strong><small>{r.cooling_issues} cooling centre {r.cooling_issues===1?'issue':'issues'}</small></div><b>{r.reports}</b></div>)}</div>:<p className="insight-empty">No published reports in this period.</p>}
      </InsightPanel><InsightPanel title="Membership and support" subtitle={`Activity during the last ${d.days} days`}><div className="insight-pair"><div><strong>{d.accounts.new_members}</strong><span>New community members</span></div><div><strong>{d.support.received}</strong><span>Support messages received</span></div></div><div className="insight-fact"><MessageSquare size={18}/><span><b>{d.support.resolved}</b> support messages marked resolved in this period.</span></div><div className="insight-policy"><Users size={20}/><p><b>{d.accounts.warned} active accounts have a warning.</b><br/>Warning at 15 rejected or removed reports. Automatic deactivation at 20.</p></div></InsightPanel></div>
      <div className="insight-section-heading"><div><h3>Heat conditions and forecast readiness</h3></div></div>
      <div className="insight-grid"><InsightPanel title="Recorded heat conditions" subtitle={`Last ${d.days} days · ${d.weather.readings} saved weather readings`}>
        {d.weather.readings?<><div className="insight-pair"><div><strong>{valueText(d.weather.average,'°C')}</strong><span>Average heat index</span></div><div><strong>{valueText(d.weather.peak,'°C')}</strong><span>Peak heat index</span></div></div><Plot data={weatherChart} label="Daily average and peak recorded heat index"/><details className="insight-data-table"><summary>View daily readings</summary><table><thead><tr><th>Date (MYT)</th><th>Average °C</th><th>Peak °C</th><th>Readings</th></tr></thead><tbody>{d.daily.map(r=><tr key={r.day}><td>{shortDay(r.day)}</td><td>{r.average}</td><td>{r.peak}</td><td>{r.readings}</td></tr>)}</tbody></table></details></>:<p className="insight-empty">No weather readings recorded in this period.</p>}
      </InsightPanel><InsightPanel title="Upcoming heat outlook" subtitle="Latest saved model forecast · next 24 hours">
        <div className="insight-big-number">{valueText(d.forecast.next24.peak,'°C')}<span>Predicted peak heat index</span></div><div className="insight-pair"><div><strong>{d.forecast.next24.moderate}</strong><span>Moderate Risk Hours</span></div><div><strong>{d.forecast.next24.high}</strong><span>High Risk Hours</span></div></div><dl className="insight-run-details"><div><dt>Forecast hours available</dt><dd>{d.forecast.points.length} within the next 72 hours</dd></div><div><dt>Latest model input</dt><dd>{formatTime(d.forecast.batch?.input_at)}</dd></div><div><dt>Latest prediction job</dt><dd>{d.forecast.job?d.forecast.job.status+' · '+formatTime(d.forecast.job.started_at):'No recorded job'}</dd></div><div><dt>Active automatic alerts</dt><dd>{d.forecast.activeAlerts}</dd></div></dl><p className="insight-caption">{d.forecast.next24.hours} forecast hours available in the next 24 hours.</p><button type="button" className="insight-text-button" onClick={()=>ctx.P('heat')}>View heat risk and model evaluation <ArrowUpRight size={16}/></button>
      </InsightPanel></div>
      <InsightPanel title="Turn insights into action" subtitle="Current priorities across every date" className="no-print"><QueueLinks data={d} P={ctx.P}/></InsightPanel>
    </>}
  </div>{current&&<AnalyticsPdf data={d} reportChart={reportChart} weatherChart={weatherChart}/>}</section>;
}
