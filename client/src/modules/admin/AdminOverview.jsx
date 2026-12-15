import React,{useEffect,useMemo,useRef,useState} from 'react';
import { useAdminTab } from '../../lib/adminNavigation.js';
import HeatModelEvaluation from './HeatModelEvaluation.jsx';
import {api} from '../../lib/api.js';
import {Line} from 'react-chartjs-2';
import {
  Sun, ClipboardList, Building2, Users, ArrowUpRight, RefreshCw,
  CloudSun, ChartNoAxesCombined, FlaskConical, GitCompareArrows, BellRing, Clock3, ThermometerSun, Activity, CheckCircle2, LifeBuoy, MapPin, LocateFixed, Thermometer, Droplets, Cloud, CloudRain, Wind, AlertTriangle,
} from 'lucide-react';
import {
  useInsights, InsightMetric, InsightLoadState, AdminSkyline,
  formatTime, valueText,
} from './Analytics.jsx';

const dayLabel = value => new Date(value+'T00:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short'});
const hourLabel = value => new Date(value).toLocaleTimeString('en-MY',{timeZone:'Asia/Kuala_Lumpur',hour:'numeric',minute:'2-digit',hour12:true});

export function AdminCurrentWeather({ctx}){
  const {weather,weatherLoading,weatherScope,setWeatherScope,refreshWeather,getWeather,locate,userCoords}=ctx;
  const personal=weatherScope==='location',risk=weather?.risk_level;
  const temperature=value=>value!=null&&Number.isFinite(Number(value))?Number(value).toFixed(1):'—';
  const place=personal?(weather?.location_name||'My current location'):'Kuala Lumpur';
  const condition=weather?.weather_description||'Unavailable',rain=/rain|storm|drizzle/i.test(condition),clear=/clear|sunny/i.test(condition);
  return <section className="admin-current-weather" aria-label="Current weather" aria-busy={weatherLoading}>
    <div className="acw-controls"><h3>Current conditions</h3><button type="button" className="btn secondary" disabled={weatherLoading} onClick={()=>{setWeatherScope('city');refreshWeather();}}><RefreshCw size={15}/>Refresh KL weather</button>{personal&&userCoords&&<button type="button" className="btn secondary" disabled={weatherLoading} onClick={()=>getWeather(userCoords)}><RefreshCw size={15}/>Refresh my location</button>}<button type="button" className="btn secondary" disabled={weatherLoading} onClick={()=>locate(()=>setWeatherScope('location'))}><LocateFixed size={15}/>{personal?'Detect location again':'Use my location'}</button></div>
    <div className="acw-hero"><header><span><MapPin size={17}/>{place}</span><time dateTime={weather?.observed_at}>{weather?.observed_at?formatTime(weather.observed_at):'Reading unavailable'}</time></header>
      <div className="acw-reading"><span>Feels like</span><strong>{temperature(weather?.feels_like_c)}<small>°C</small></strong><span className={'acw-risk '+(risk||'unknown')}>{risk==='Low'?<CheckCircle2 size={16}/>:<AlertTriangle size={16}/>} {risk?risk+' heat risk':'Reading unavailable'}</span></div>
      <div className="acw-art" aria-hidden="true"><div className="acw-glow"/>{clear?<Sun className="acw-sun"/>:<><Cloud className="acw-cloud-back"/>{rain?<CloudRain className="acw-cloud-front"/>:<Cloud className="acw-cloud-front"/>}<Wind className="acw-wind"/></>}</div>
      <div className="acw-facts"><div className="acw-condition">{rain?<CloudRain size={20}/>:clear?<Sun size={20}/>:<Cloud size={20}/>}<b>{condition}</b></div><div className="acw-fact"><span><Thermometer/></span><div><small>Air temperature</small><b>{temperature(weather?.temperature_c)}°C</b></div></div><div className="acw-fact"><span><Droplets/></span><div><small>Humidity</small><b>{weather?.humidity!=null?weather.humidity+'%':'—'}</b></div></div></div>
    </div>
    {ctx.weatherError&&<p className="notice" role="alert">{ctx.weatherError}</p>}{ctx.locationError&&ctx.locationError!==ctx.weatherError&&<p className="notice" role="alert">{ctx.locationError}</p>}
  </section>;
}
const chartOptions = {
  responsive:true, maintainAspectRatio:false,
  plugins:{legend:{display:false},tooltip:{displayColors:false}},
  layout:{padding:{top:9,right:8,bottom:0,left:0}},
  scales:{
    x:{grid:{display:false},border:{display:false},ticks:{maxTicksLimit:6,maxRotation:0,font:{size:11},color:'#718278'}},
    y:{border:{display:false},grid:{color:'#dbe5de78'},ticks:{maxTicksLimit:4,font:{size:11},color:'#718278'}},
  },
};

function CardHeading({number,icon:Icon,title,detail,tag}){
  return <header className="od-card-heading">
    <div><span className="od-card-kicker">{number} / {detail}</span><h3><Icon size={18}/>{title}</h3></div>
    <span className="od-card-tag">{tag}</span>
  </header>;
}

export default function AdminOverview({ctx}){
  const {user,P,weather}=ctx;
  const {data,error,loading,reload}=useInsights(7);
  const forecast=data?.forecast;
  const forecastHours=forecast?.next24.hours||0;
  const forecastPoints=forecastHours?forecast.points.slice(0,forecastHours):[];
  const daily=data?.daily||[];
  const forecastChart={labels:forecastPoints.map(p=>hourLabel(p.target_at)),datasets:[{
    label:'Predicted heat index °C',data:forecastPoints.map(p=>p.feels_like_c),
    borderColor:'#b77c35',backgroundColor:'#e9b75b24',fill:true,tension:.35,borderWidth:2.5,
    pointRadius:2,pointBackgroundColor:'#b77c35',pointBorderWidth:0,pointHoverRadius:5,
  }]};
  const historyChart={labels:daily.map(r=>dayLabel(r.day)),datasets:[{
    label:'Recorded average heat index °C',data:daily.map(r=>r.average),
    borderColor:'#287f71',backgroundColor:'#65a58b20',fill:true,tension:.35,borderWidth:2.5,
    pointRadius:3,pointBackgroundColor:'#287f71',pointBorderColor:'#fff',pointBorderWidth:2,pointHoverRadius:5,
  }]};
  const actions=data?[
    {page:'reports',icon:ClipboardList,label:'Review requests',count:data.reports.review_backlog,note:'Awaiting your decision',tone:'amber'},
    {page:'centres',icon:Building2,label:'Centre checks',count:data.queue.attention,note:'Need information or a recheck',tone:'teal'},
    {page:'support',icon:LifeBuoy,label:'Support problems',count:data.support.open_problems,note:'Unresolved app problems',tone:'blue'},
    {page:'users',icon:Users,label:'Account warnings',count:data.accounts.warned,note:'Members at 15–19 reports',tone:'rose'},
  ]:[];

  return <section className="admin-workspace admin-overview-v3">
    <header className="od-welcome">
      <div className="od-welcome-copy">
        <span className="od-eyebrow"><span/> HEATSAFE KL / ADMIN WORKSPACE</span>
        <h2>Your city.<br/><em>A clearer view.</em></h2>
        <p>Welcome, {user?.fullName?.split(' ')[0]||'Administrator'}.<br/>A little oversight makes a cooler, better-informed city.</p>
        <button type="button" onClick={()=>P('trends')} className="od-hero-link">Explore city insights <ArrowUpRight size={17}/></button>
      </div>
      <div className="od-city-art"><AdminSkyline/></div>
      <div className="od-current-weather">
        <span className="od-weather-label"><Sun size={19}/> KUALA LUMPUR · NOW</span>
        <div className="od-weather-value">{valueText(weather?.feels_like_c)}<span>°C</span></div>
        <span className="od-weather-caption">Current heat index</span>
        <span className={'od-risk-label '+(weather?.risk_level||'unknown')}><i/>{weather?.risk_level?weather.risk_level+' risk':'Awaiting weather'}</span>
        <small>{formatTime(weather?.observed_at)}</small>
      </div>
    </header>

    {error&&<p className="insight-error" role="alert">{error}<button type="button" onClick={reload}>Retry</button></p>}
    {!data?<InsightLoadState error={error} loading={loading} reload={reload}/>:<>
      <div className="od-section-heading"><div><span className="od-eyebrow">THE CITY AT A GLANCE</span><h3>Small signals. Clear priorities.</h3></div><button type="button" disabled={loading} className="od-refresh" onClick={reload}><RefreshCw size={15}/>{loading?'Updating…':'Refresh snapshot'}</button></div>
      <div className="insight-metrics od-metrics">
        <InsightMetric icon={ClipboardList} label="Reports to review" value={data.reports.review_backlog} note="Awaiting a review decision" tone="amber" onClick={()=>P('reports')}/>
        <InsightMetric icon={Building2} label="Published cooling centres" value={data.centres.published} note={`${data.centres.no_purchase} with no purchase needed`} onClick={()=>P('centres')}/>
        <InsightMetric icon={Users} label="Active community members" value={data.accounts.active} note={`${data.accounts.warned} with an account warning`} tone="blue" onClick={()=>P('users')}/>
        <InsightMetric icon={BellRing} label="Active forecast alerts" value={forecast.activeAlerts} note="Automatic heat advisories" tone="rose" onClick={()=>P('alerts')}/>
      </div>

      <div className="od-equal-row od-weather-row">
        <section className="od-card od-forecast-card">
          <CardHeading number="01" icon={ThermometerSun} title="The next 24 hours" detail="LOOKING AHEAD" tag="Forecast"/>
          <div className="od-stat-row"><div><strong>{valueText(forecast.next24.peak,'°C')}</strong><span>Predicted peak heat index</span></div><div className="od-forecast-counts"><span><i className="risk-dot moderate"/><b>{forecast.next24.moderate}</b> moderate risk hours</span><span><i className="risk-dot high"/><b>{forecast.next24.high}</b> high risk hours</span></div></div>
          <div className="od-chart">{forecastHours?<Line data={forecastChart} options={chartOptions} role="img" aria-label="Predicted hourly heat index for the next 24 hours"/>:<div className="od-empty"><Clock3 size={29}/><strong>No upcoming forecast hours</strong><p>Check the prediction workflow for a newer forecast.</p></div>}</div>
          <footer className="od-card-footer"><small>{forecastHours} hourly predictions available · MYT</small><button type="button" onClick={()=>P('heat')}>View forecast <ArrowUpRight size={15}/></button></footer>
        </section>
        <section className="od-card od-history-card">
          <CardHeading number="02" icon={Activity} title="The past seven days" detail="LOOKING BACK" tag="Recorded"/>
          <div className="od-stat-row"><div><strong>{valueText(data.weather.average,'°C')}</strong><span>Average recorded heat index</span></div><div className="od-secondary-stat"><strong>{valueText(data.weather.peak,'°C')}</strong><span>Peak recorded heat index</span></div></div>
          <div className="od-chart">{daily.length?<Line data={historyChart} options={chartOptions} role="img" aria-label="Daily average recorded heat index over the past seven days"/>:<div className="od-empty"><Activity size={29}/><strong>No recorded readings yet</strong><p>Saved weather readings will form this trend.</p></div>}</div>
          <footer className="od-card-footer"><small>{valueText(data.weather.readings)} readings · {daily.length} {daily.length===1?'day':'days'} with data</small><button type="button" onClick={()=>P('trends')}>Explore trends <ArrowUpRight size={15}/></button></footer>
        </section>
      </div>

      <div className="od-equal-row od-work-row">
        <section className="od-card od-action-card">
          <CardHeading number="03" icon={CheckCircle2} title="Where your attention helps" detail="YOUR NEXT STEPS" tag="Current"/>
          <div className="od-action-tiles">{actions.map(({page,icon:Icon,label,count,note,tone})=><button type="button" className={'od-action-tile tone-'+tone} key={page} onClick={()=>P(page)}><span className="od-tile-top"><Icon size={18}/><strong>{valueText(count)}</strong><ArrowUpRight size={15}/></span><b>{label}</b><small>{note}</small></button>)}</div>
          <footer className="od-card-footer"><small>Current queues across all dates</small><span className="od-live-dot"><i/> Live snapshot</span></footer>
        </section>
        <section className="od-card od-review-card">
          <CardHeading number="04" icon={ClipboardList} title="First in the review queue" detail="COMMUNITY DESK" tag={`${data.reports.review_backlog} waiting`}/>
          <div className="od-review-content"><div className="od-review-window" tabIndex={data.reviewQueue.length>2?0:undefined} role="region" aria-label="Oldest review requests">
            {data.reviewQueue.length?<div className="od-review-items">{data.reviewQueue.map((r,i)=><button type="button" key={r.id} onClick={()=>P('reports')} title={r.title}><span className="od-review-order">{String(i+1).padStart(2,'0')}</span><div><strong>{r.title}</strong><small>#{r.id} · {formatTime(r.created_at)}</small></div><ArrowUpRight size={17}/></button>)}</div>:<div className="od-empty od-queue-clear"><CheckCircle2 size={30}/><strong>You’re all caught up</strong><p>New review requests will appear here.</p></div>}
          </div><div className="od-week-pulse"><span>PAST<br/>7 DAYS</span><div><b>{data.reports.total}</b><small>Submitted</small></div><div><b>{data.reports.published}</b><small>Published</small></div><div><b>{valueText(data.reports.review_hours,'h')}</b><small>Avg. decision time</small></div></div></div>
          <footer className="od-card-footer"><small>Oldest submissions first</small><button type="button" onClick={()=>P('reports')}>Open report queue <ArrowUpRight size={15}/></button></footer>
        </section>
      </div>
      <p className="od-updated">Snapshot updated {formatTime(data.generatedAt)}</p>
    </>}
  </section>;
}


const forecastTime = value => new Date(value).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
const number = value => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value).toFixed(1) : '—';

function useAdminHeatTheme(){
  const [dark,setDark]=useState(document.documentElement.dataset.theme==='dark');
  useEffect(()=>{const observer=new MutationObserver(()=>setDark(document.documentElement.dataset.theme==='dark'));observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});return()=>observer.disconnect();},[]);
  return dark;
}

export function AdminHeatRisk({ctx}){
  const [tab,setTab]=useAdminTab(ctx.user?.id, 'heat', ['current','prediction','evaluation','comparison'], 'current');
  const tabs=[['current','Current Weather',CloudSun],['prediction','Prediction',ChartNoAxesCombined],['evaluation','Model Evaluation',FlaskConical],['comparison','Prediction vs Real Temperature',GitCompareArrows]];
  const keys=tabs.map(t=>t[0]);
  const moveTab=(event,index)=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    setTab(keys[next]);document.getElementById('admin-heat-tab-'+keys[next])?.focus();
  };
  return <section className="admin-heat-focused admin-heat-tabs">
    <div className="hrt-tabs" role="tablist" aria-label="Heat Risk sections">{tabs.map(([key,label,Icon],index)=><button key={key} type="button" role="tab" id={'admin-heat-tab-'+key} aria-controls={'admin-heat-panel-'+key} aria-selected={tab===key} tabIndex={tab===key?0:-1} onClick={()=>setTab(key)} onKeyDown={event=>moveTab(event,index)}><Icon size={18}/><span>{label}</span></button>)}</div>
    {tabs.map(([key])=><section key={key} id={'admin-heat-panel-'+key} role="tabpanel" aria-labelledby={'admin-heat-tab-'+key} hidden={tab!==key}>
      {tab===key&&(key==='current'?<><AdminCurrentWeather ctx={ctx}/><AdminRiskReference risk={ctx.weather?.risk_level}/></>:key==='prediction'?<AdminHeatForecast/>:key==='evaluation'?<HeatModelEvaluation/>:<ForecastComparison observedAt={ctx.weather?.observed_at}/>)}
    </section>)}
  </section>;
}

function AdminRiskReference({risk}){
  const levels=[['Low','≤ 32°C','Stay hydrated and use sensible precautions.'],['Moderate','> 32°C – 40°C','Take shade breaks and limit strenuous activity.'],['High','> 40°C','Reduce exposure and move to a cooler place.']];
  return <section className="hrt-risk-reference" aria-label="Risk level reference"><h3>Risk level reference</h3><div className="hrt-risk-grid">{levels.map(([label,range,advice])=><article key={label} className={'hrt-risk '+label.toLowerCase()+(risk===label?' current':'')}><div><h4><i aria-hidden="true"/>{label}</h4>{risk===label&&<small>Current level</small>}</div><strong>{range}</strong><p>{advice}</p></article>)}</div></section>;
}

function AdminHeatForecast() {
  const isAdmin = true;
  const [data, setData] = useState(null), [error, setError] = useState('');
  const [windowHours, setWindowHours] = useState(72), [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      if (document.hidden) return;
      try {
        const result = await api('/weather/forecast', { signal: controller.signal });
        setData(result); setError('');

      } catch (e) { if (e.name !== 'AbortError') { setData(null); setError(e.message); } }
    };
    load(); const timer = setInterval(load, 60000);
    const observer = new MutationObserver(() => setDark(document.documentElement.dataset.theme === 'dark'));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { controller.abort(); clearInterval(timer); observer.disconnect(); };
  }, [isAdmin]);
  const points = data?.forecasts || [];
  const visible = points.filter(p => Number(p.horizon_hours) <= windowHours);
  const peak = visible.reduce((a, p) => !a || Number(p.feels_like_c) > Number(a.feels_like_c) ? p : a, null);
  const chart = useMemo(() => ({
    labels: visible.map(p => forecastTime(p.target_at)),
    datasets: [
      { label: 'Predicted feels-like temperature °C', data: visible.map(p => Number(p.feels_like_c)), borderColor: dark ? '#ffba83' : '#ce6a34', backgroundColor: dark ? '#ffba831c' : '#e9a16820', fill: true, tension: .25, pointRadius: windowHours > 24 ? 1.5 : 3 },
      { label: 'Predicted air temperature °C', data: visible.map(p => Number(p.temperature_c)), borderColor: dark ? '#88dcd2' : '#6488a8', tension: .25, pointRadius: windowHours > 24 ? 1 : 2 },
    ],
  }), [data, windowHours, dark]);
  const color = dark ? '#dce5f4' : '#506675', grid = dark ? '#3c465a' : '#e1e7eb';
  return <section className={"panel heat-forecast"+(isAdmin?"":" hp-modern-forecast")} aria-label="Kuala Lumpur feels-like temperature forecast">
    <header className="panelhead"><div><h3>Upcoming heat forecast</h3><p>Kuala Lumpur · Hourly predictions</p></div><span className="pill draft" title={data?.batch ? `Generated ${forecastTime(data.batch.issued_at)} MYT${data.stale ? '; awaiting a new update' : ''}` : undefined} aria-label={data?.stale ? `Previous forecast, generated ${forecastTime(data.batch.issued_at)} MYT; awaiting a new update` : undefined}>{data?.stale ? 'Previous forecast' : 'ML forecast estimate'}</span></header>
    {points.length ? <>
      <div className="forecast-choices" role="group" aria-label="Forecast window">{[24, 48, 72].map(h => {
        const p = points.filter(p => Number(p.horizon_hours) <= h && p.feels_like_c != null).reduce((a,p)=>!a || Number(p.feels_like_c)>Number(a.feels_like_c)?p:a,null);
        return <button key={h} type="button" className={'forecast-choice' + (windowHours === h ? ' selected' : '')} aria-pressed={windowHours === h} onClick={() => setWindowHours(h)}>
          <span>{isAdmin?`Next ${h} hours`:`${h} hours`}</span><strong>{p ? number(p.feels_like_c) + '°C' : '—'}</strong><small>{p ? 'Peak: ' + forecastTime(p.target_at) + ' MYT' : 'Estimate unavailable'}</small>{p && <span className={'pill ' + p.risk_level} aria-label={`${p.risk_level} Heat Risk within ${h} hours`}>{p.risk_level} Heat Risk</span>}
        </button>;
      })}</div>
      {peak && <div className="forecast-peak"><div><small>PEAK FEELS LIKE</small><b>{number(peak.feels_like_c)}°C · {forecastTime(peak.target_at)} MYT</b></div><span className={'pill ' + peak.risk_level}>{peak.risk_level} Heat Risk</span></div>}
      <div className="forecast-plot"><Line data={chart} aria-label="Predicted feels-like temperature and air temperature by hour" role="img" options={{ responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { position: 'bottom', labels: { color, boxWidth: 14, padding: 18 } }, tooltip: { callbacks: { afterBody: items => visible[items[0]?.dataIndex] ? visible[items[0].dataIndex].risk_level + ' Heat Risk' : '' } } },
        scales: { x: { grid: { display: false }, ticks: { color, maxTicksLimit: 4, maxRotation: 0, callback: (_value, i) => visible[i] ? [new Date(visible[i].target_at).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short' }), new Date(visible[i].target_at).toLocaleTimeString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', hour12: true })] : '' }, title: { display: true, text: 'Malaysia time', color } }, y: { grid: { color: grid }, ticks: { color }, title: { display: true, text: '°C', color } } } }} /></div>
      <details className="forecast-hour-details"><summary>View all {visible.length} hourly estimates</summary><div className={isAdmin?"forecast-hour-grid":"hp-hour-table"}>{visible.map(p => <article key={p.horizon_hours}><time dateTime={p.target_at}>{forecastTime(p.target_at)} MYT</time><b>{number(p.feels_like_c)}°C <span className={'pill ' + p.risk_level}>{p.risk_level} Heat Risk</span></b><small>Air {number(p.temperature_c)}°C · Humidity {Math.round(Number(p.humidity))}%</small></article>)}</div></details>
    </> : <p role="status">{error ? isAdmin ? error : 'Forecasts are temporarily unavailable.' : data?.message || 'Loading hourly forecasts…'}</p>}
  </section>;
}

function ForecastComparison({observedAt}) {
  const [days,setDays]=useState(7),[lead,setLead]=useState(1),[metric,setMetric]=useState('temperature_c'),[page,setPage]=useState(0);
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[updating,setUpdating]=useState(false),[revision,setRevision]=useState(0);
  const dark=useAdminHeatTheme(),manualRequest=useRef(null);
  useEffect(()=>()=>manualRequest.current?.abort(),[]);
  useEffect(()=>{
    const controller=new AbortController();let active=true;
    setLoading(true);setData(null);setError('');setPage(0);
    const path='/admin/forecast/comparison?days='+days+'&lead='+lead;
    const load=()=>api(path,{signal:controller.signal}).then(result=>{if(active){setData(result);setError('');}}).catch(e=>{if(active&&e.name!=='AbortError')setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    load();const timer=setInterval(()=>{if(!document.hidden)load();},60000);
    return()=>{active=false;controller.abort();clearInterval(timer);};
  },[days,lead,observedAt,revision]);
  async function updateReferences(){
    const controller=new AbortController();manualRequest.current=controller;setUpdating(true);setError('');
    try {await api('/admin/forecast/comparison/refresh?days='+days+'&lead='+lead,{method:'POST',signal:controller.signal});if(!controller.signal.aborted)setRevision(v=>v+1);}
    catch(e){if(e.name!=='AbortError')setError(e.message);}finally{if(!controller.signal.aborted)setUpdating(false);}
  }
  const rows=data?.rows||[],stats=metric==='feels_like_c'?data?.feels_like:data?.temperature;
  const value=v=>v==null?'—':Number(v).toFixed(2),disabled=loading||updating;
  const currentPage=Math.min(page,Math.max(0,Math.ceil(rows.length/6)-1)),start=currentPage*6;
  const chartRows=[...rows].reverse(),ink=dark?'#c6d7d0':'#708984',grid=dark?'#3c514c':'#e2ebe6';
  return <section className="hrt-surface hrt-comparison" aria-label="Prediction vs Real Temperature" aria-busy={disabled}>
    <header className="hrt-panel-head"><div><h3>Prediction vs Real Temperature</h3><p>Earlier predictions matched to retrieved hourly readings</p></div><button type="button" className="btn secondary" disabled={disabled} onClick={updateReferences}><RefreshCw size={15}/>{updating?'Retrieving…':'Update comparison'}</button></header>
    <div className="hrt-controls">
      <label>Temperature<select value={metric} onChange={e=>setMetric(e.target.value)}><option value="temperature_c">Air temperature</option><option value="feels_like_c">Feels like</option></select></label>
      <label>Activity period<select disabled={disabled} value={days} onChange={e=>setDays(Number(e.target.value))}>{[7,14,30].map(n=><option key={n} value={n}>Last {n} days</option>)}</select></label>
      <label>Forecast lead time<select disabled={disabled} value={lead} onChange={e=>setLead(Number(e.target.value))}>{[1,24,48,72].map(n=><option key={n} value={n}>{n}-hour forecast</option>)}</select></label>
    </div>
    {error&&<p role="alert" className="notice">{error}</p>}
    {loading?<p role="status" className="hrt-empty">Loading comparisons…</p>:!rows.length?<p role="status" className="hrt-empty">No matched hours yet. Use Update comparison after a saved forecast reaches its target hour.</p>:<>
      <div className="hrt-stat-grid">{[['Matched hours',stats?.samples?.toLocaleString()||'0',''],['Average error · MAE',value(stats?.mae_c),'°C'],['RMSE',value(stats?.rmse_c),'°C'],['Bias',value(stats?.bias_c),'°C']].map(([label,v,unit])=><div className="hrt-stat" key={label}><small>{label}</small><strong>{v}<span>{unit}</span></strong></div>)}</div>
      <div className="hrt-comparison-plot"><Line data={{datasets:[
        {label:'Predicted temperature °C',data:chartRows.map(r=>({x:+new Date(r.target_at),y:Number(r['predicted_'+metric])})),borderColor:dark?'#bba1dc':'#9175b2',backgroundColor:'#9175b222',borderDash:[5,3],pointRadius:chartRows.length>72?0:2,tension:.2},
        {label:'Retrieved temperature °C',data:chartRows.map(r=>({x:+new Date(r.target_at),y:Number(r['reference_'+metric])})),borderColor:dark?'#8dcbb5':'#389b83',backgroundColor:'#389b8322',pointRadius:chartRows.length>72?0:2,tension:.2},
      ]}} options={{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom',labels:{color:ink,boxWidth:18,padding:18}},tooltip:{callbacks:{title:items=>items[0]?formatTime(items[0].parsed.x):''}}},scales:{x:{type:'linear',grid:{display:false},ticks:{color:ink,maxTicksLimit:5,maxRotation:0,callback:value=>formatTime(value)},title:{display:true,text:'Malaysia time',color:ink}},y:{grid:{color:grid},ticks:{color:ink},title:{display:true,text:'°C',color:ink}}}}} role="img" aria-label="Earlier predictions compared with retrieved hourly temperatures"/></div>
      <div className="hrt-table-wrap" role="region" aria-label="Hourly forecast comparison records" tabIndex={0}><table><thead><tr>{['Target hour · MYT','Forecast saved · MYT','Predicted','Retrieved','Absolute error'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{rows.slice(start,start+6).map(r=><tr key={r.id}><td>{formatTime(r.target_at).replace(/ MYT$/,'')}</td><td>{formatTime(r.issued_at).replace(/ MYT$/,'')}</td><td><b>{value(r['predicted_'+metric])}°C</b></td><td>{value(r['reference_'+metric])}°C</td><td>{value(Math.abs(r['predicted_'+metric]-r['reference_'+metric]))}°C</td></tr>)}</tbody></table></div>
      <div className="hrt-pagination"><small>{start+1}–{Math.min(start+6,rows.length)} of {rows.length} matched hours</small><div><button type="button" className="btn secondary" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Previous</button><button type="button" className="btn secondary" disabled={start+6>=rows.length} onClick={()=>setPage(currentPage+1)}>Next</button></div></div>
    </>}
  </section>;
}
