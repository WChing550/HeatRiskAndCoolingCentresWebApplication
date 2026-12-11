import React from 'react';
import {Line} from 'react-chartjs-2';
import {
  Sun, ClipboardList, Building2, Users, ArrowUpRight, RefreshCw,
  BellRing, Clock3, ThermometerSun, Activity, CheckCircle2, LifeBuoy, MapPin, LocateFixed, Thermometer, Droplets, Cloud, CloudRain, Wind, AlertTriangle,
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
    <div className="acw-controls"><button type="button" className="btn secondary" disabled={weatherLoading} onClick={()=>{setWeatherScope('city');refreshWeather();}}><RefreshCw size={15}/>Refresh KL weather</button>{personal&&userCoords&&<button type="button" className="btn secondary" disabled={weatherLoading} onClick={()=>getWeather(userCoords)}><RefreshCw size={15}/>Refresh my location</button>}<button type="button" className="btn secondary" disabled={weatherLoading} onClick={()=>locate(()=>setWeatherScope('location'))}><LocateFixed size={15}/>{personal?'Detect location again':'Use my location'}</button></div>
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
