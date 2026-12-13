import React, { useEffect, useMemo, useState } from 'react';
import { LocateFixed, RefreshCw, MapPin, Thermometer, Droplets, Cloud, ShieldCheck, CheckCircle2, ArrowUpRight } from 'lucide-react';
import { Line } from 'react-chartjs-2';
import { api } from '../../lib/api.js';
import './heat-pages.css';
import HeatModelEvaluation from '../admin/HeatModelEvaluation.jsx';

const forecastTime = value => new Date(value).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
const number = value => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value).toFixed(1) : '—';

function HeatForecast({ isAdmin }) {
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
  // The API returns only future hourly targets, in chronological order.
  const visible = points.slice(0, windowHours);
  const peak = visible.reduce((a, p) => !a || Number(p.feels_like_c) > Number(a.feels_like_c) ? p : a, null);
  const chart = useMemo(() => ({
    labels: visible.map(p => forecastTime(p.target_at)),
    datasets: [
      { label: 'Predicted heat index °C', data: visible.map(p => Number(p.feels_like_c)), borderColor: dark ? '#ffba83' : '#ce6a34', backgroundColor: dark ? '#ffba831c' : '#e9a16820', fill: true, tension: .25, pointRadius: windowHours > 24 ? 1.5 : 3 },
      { label: 'Predicted air temperature °C', data: visible.map(p => Number(p.temperature_c)), borderColor: dark ? '#88dcd2' : '#6488a8', tension: .25, pointRadius: windowHours > 24 ? 1 : 2 },
    ],
  }), [data, windowHours, dark]);
  const color = dark ? '#dce5f4' : '#506675', grid = dark ? '#3c465a' : '#e1e7eb';
  return <section className={"panel heat-forecast"+(isAdmin?"":" hp-modern-forecast")} aria-label="Kuala Lumpur heat index forecast">
    <header className="panelhead"><div><small className="eyebrow">LOOK AHEAD · KUALA LUMPUR</small><h3>Upcoming heat forecast</h3><p>{data?.stale ? `${points.length} upcoming hourly estimates from the previous forecast.` : data && points.length < 72 ? `${points.length} upcoming hourly estimates available.` : 'Hourly heat index estimates for the next 72 hours.'}</p></div><span className="pill draft" title={data?.batch ? `Generated ${forecastTime(data.batch.issued_at)} MYT${data.stale ? '; awaiting a new update' : ''}` : undefined} aria-label={data?.stale ? `Previous forecast, generated ${forecastTime(data.batch.issued_at)} MYT; awaiting a new update` : undefined}>{data?.stale ? 'Previous forecast' : 'ML forecast estimate'}</span></header>
    {points.length ? <>
      <div className="forecast-choices" role="group" aria-label="Forecast window">{[24, 48, 72].map(h => {
        const p = points.slice(0, h).filter(p => p.feels_like_c != null).reduce((a,p)=>!a || Number(p.feels_like_c)>Number(a.feels_like_c)?p:a,null);
        return <button key={h} type="button" className={'forecast-choice' + (windowHours === h ? ' selected' : '')} aria-pressed={windowHours === h} onClick={() => setWindowHours(h)}>
          <span>{isAdmin?`Next ${h} hours`:`${h} hours`}</span><strong>{p ? number(p.feels_like_c) + '°C' : '—'}</strong><small>{p ? 'Peak: ' + forecastTime(p.target_at) + ' MYT' : 'Estimate unavailable'}</small>{p && <span className={'pill ' + p.risk_level} aria-label={`${p.risk_level} Heat Risk within ${h} hours`}>{p.risk_level} Heat Risk</span>}
        </button>;
      })}</div>
      {peak && <div className="forecast-peak"><div><small>{visible.length < windowHours ? `HIGHEST IN ${visible.length} AVAILABLE HOURS` : `HIGHEST IN THIS ${windowHours}-HOUR WINDOW`}</small><b>{number(peak.feels_like_c)}°C · {forecastTime(peak.target_at)} MYT</b></div><span className={'pill ' + peak.risk_level}>{peak.risk_level} Heat Risk</span></div>}
      <div className="forecast-plot"><Line data={chart} aria-label="Predicted heat index and air temperature by hour" role="img" options={{ responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { position: 'bottom', labels: { color, boxWidth: 14, padding: 18 } }, tooltip: { callbacks: { afterBody: items => visible[items[0]?.dataIndex] ? visible[items[0].dataIndex].risk_level + ' Heat Risk' : '' } } },
        scales: { x: { grid: { display: false }, ticks: { color, maxTicksLimit: 4, maxRotation: 0, callback: (_value, i) => visible[i] ? [new Date(visible[i].target_at).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short' }), new Date(visible[i].target_at).toLocaleTimeString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', hour12: true })] : '' }, title: { display: true, text: 'Malaysia time', color } }, y: { grid: { color: grid }, ticks: { color }, title: { display: true, text: '°C', color } } } }} /></div>
      <details className="forecast-hour-details"><summary>View all {visible.length} hourly estimates</summary><div className={isAdmin?"forecast-hour-grid":"hp-hour-table"}>{visible.map(p => <article key={p.horizon_hours}><time dateTime={p.target_at}>{forecastTime(p.target_at)} MYT</time><b>{number(p.feels_like_c)}°C <span className={'pill ' + p.risk_level}>{p.risk_level} Heat Risk</span></b><small>Air {number(p.temperature_c)}°C · Humidity {Math.round(Number(p.humidity))}%</small></article>)}</div></details>
    </> : <p role="status">{error ? isAdmin ? error : 'Forecasts are temporarily unavailable.' : data?.message || 'Loading hourly forecasts…'}</p>}
    {isAdmin && <HeatModelEvaluation/>}
  </section>;
}

export default function HeatRisk({ ctx }) {
  const {
    page,
    weather,
    weatherError,
    getWeather,
    locate,
    dt,
    Panel,
    isAdmin,
    weatherScope = 'city',
    setWeatherScope,
    userCoords,
    weatherLoading,
    locationError,
    refreshWeather,
  } = ctx;

  if (page !== 'heat') return null;

  const risk = weather?.risk_level;
  const personal = weatherScope === 'location';
  const placeName=weather?.location_name || (weather?.city && weather.city!=='My location'?weather.city:'Place name unavailable');

  const tone = ['Low','Moderate','High'].includes(risk) ? risk.toLowerCase() : 'unknown';
  const levels = [{name:'Low',range:'≤ 32°C',color:'#86b99b'},{name:'Moderate',range:'> 32 to 40°C',color:'#dfb15d'},{name:'High',range:'> 40°C',color:'#d88e98'}];
  const active = levels.findIndex(l=>l.name===risk);
  const reading = number(weather?.feels_like_c);
  if (!isAdmin) return <div className="hs-heat-pages hp-final">
    <div className="hp-current-grid">
      <section className="hp-panel hp-current" aria-busy={weatherLoading}>
        <header className="hp-location-head"><MapPin size={22}/><div><h3>{personal ? 'My current location' : 'Kuala Lumpur weather'}</h3><small>{personal ? placeName+' · ' : ''}{weather?.observed_at ? forecastTime(weather.observed_at)+' MYT' : 'Reading unavailable'}</small></div></header>
        <div className="hp-location-buttons"><button type="button" disabled={weatherLoading} onClick={()=>{setWeatherScope('city');getWeather();}}><RefreshCw size={15}/>{personal?'Kuala Lumpur weather':'Refresh weather'}</button>{personal && userCoords && <button type="button" disabled={weatherLoading} onClick={()=>getWeather(userCoords)}><RefreshCw size={15}/>Refresh my location</button>}<button type="button" disabled={weatherLoading} onClick={()=>locate(()=>setWeatherScope('location'))}><LocateFixed size={15}/>{personal?'Detect location again':'Use my current location'}</button></div>
        {weatherError && <p role="alert" className="notice">{weatherError}</p>}{locationError && locationError!==weatherError && <p role="alert" className="notice">{locationError}</p>}
        <div className={'hp-gauge-card '+tone}>
          <svg className="hp-gauge" viewBox="0 0 300 166" role="img" aria-label={`Feels like ${reading} degrees Celsius; ${risk || 'unknown'} heat risk`}>
            {levels.map((l,i)=>{const a=(180-i*60-5)*Math.PI/180,b=(180-(i+1)*60+5)*Math.PI/180;return <path key={l.name} d={`M ${150+106*Math.cos(a)} ${132-106*Math.sin(a)} A 106 106 0 0 1 ${150+106*Math.cos(b)} ${132-106*Math.sin(b)}`} stroke={l.color} strokeWidth="13" strokeLinecap="round" fill="none"/>;})}
            {active>=0 && <circle cx={150+106*Math.cos((150-active*60)*Math.PI/180)} cy={132-106*Math.sin((150-active*60)*Math.PI/180)} r="8" fill="currentColor" stroke="white" strokeWidth="2.5"/>}
            <text x="150" y="79" textAnchor="middle" fontSize="11" letterSpacing="1.5" fill="currentColor">FEELS LIKE</text><text x="150" y="119" textAnchor="middle" fontSize="39" fontWeight="750" fill="currentColor">{reading}{reading==='—'?'':'°C'}</text><text x="150" y="145" textAnchor="middle" fontSize="13" fontWeight="650" fill="currentColor">{risk?risk+' heat risk':'Reading unavailable'}</text>
          </svg>
          <div className="hp-levels">{levels.map(l=><div key={l.name} className={'hp-level '+l.name.toLowerCase()+(risk===l.name?' active':'')}><b>{l.name}{risk===l.name&&<CheckCircle2 size={13}/>}</b><small>{l.range}</small></div>)}</div>
        </div><div className="hp-weather-metrics">{[{Icon:Thermometer,label:'Air temperature',value:weather?.temperature_c!=null?number(weather.temperature_c)+'°C':'—'},{Icon:Droplets,label:'Humidity',value:weather?.humidity!=null?weather.humidity+'%':'—'},{Icon:Cloud,label:'Conditions',value:weather?.weather_description||'Unavailable'}].map(({Icon,label,value})=><div key={label}><Icon size={20}/><b>{value}</b><small>{label}</small></div>)}</div>
        <small className="hp-location-note">{personal?'Local weather does not replace Kuala Lumpur city monitoring.':'Using Kuala Lumpur coordinates by default.'}</small>
      </section>
      <section className="hp-panel hp-safety"><span className="hp-safety-icon"><ShieldCheck size={28}/></span><small className="eyebrow">HEAT SAFETY GUIDANCE</small><h2>{risk==='High'?'Reduce heat exposure':risk==='Moderate'?'Take regular precautions':risk==='Low'?'Stay prepared':'No current reading'}</h2><p>{weather?.advice||'Refresh the weather to load current conditions and guidance.'}</p><div className="hp-safety-list">{['Drink water regularly','Take shade or indoor breaks','Check on vulnerable people',...(risk==='High'?['Move to a cooler indoor place and avoid strenuous activity']:[])].map(t=><div key={t}><CheckCircle2 size={19}/>{t}</div>)}</div><button type="button" className="hp-cooling-link" onClick={()=>ctx.P('centres')}>Find cooling centres <ArrowUpRight size={17}/></button></section>
    </div>
    {!personal && <HeatForecast isAdmin={false}/>}
  </div>;
  return (
    <div className={isAdmin ? undefined : "hs-heat-pages"}>
      <div className="weather-scope">
        <div>
          <MapPin size={17} />

          <span>
            <b>
              {personal ? 'My current location' : 'Kuala Lumpur weather'}
            </b>

            <small>
              {personal
                ? 'Weather near your detected coordinates. This does not replace city monitoring.'
                : 'City monitoring uses Kuala Lumpur coordinates, regardless of your device location.'}
            </small>
          </span>
        </div>

        <div className="weather-scope-actions">
          <button
            className={`btn secondary ${!personal ? 'scope-selected' : ''}`}
            disabled={weatherLoading}
            onClick={() => {
              setWeatherScope('city');
              (isAdmin ? refreshWeather : getWeather)();
            }}
          >
            <RefreshCw size={14} />
            Refresh Kuala Lumpur weather
          </button>

          {personal && userCoords && (
            <button
              className="btn secondary"
              disabled={weatherLoading}
              onClick={() => getWeather(userCoords)}
            >
              <RefreshCw size={14} />
              Refresh my location weather
            </button>
          )}

          <button
            className="btn secondary"
            disabled={weatherLoading}
            onClick={() => locate(() => setWeatherScope('location'))}
          >
            <LocateFixed size={14} />
            {personal
              ? 'Detect my location again'
              : 'Use my current location'}
          </button>
        </div>
      </div>

      {weatherError && (
        <div className="notice" role="alert">
          {weatherError}
        </div>
      )}

      {locationError && locationError !== weatherError && (
        <div className="notice" role="alert">
          {locationError}
        </div>
      )}

      <div className={isAdmin ? 'admin-heat-reading' : 'columns heatcols'}>
        <div
          className={
            'heatbox ' +
            (risk === 'High'
              ? 'high'
              : risk === 'Moderate'
                ? 'moderate'
                : risk === 'Low'
                  ? 'low'
                  : 'unavailable')
          }
          aria-busy={weatherLoading}
        >
          <div className="heatbox-head">
            <b>
              ● {personal ? 'MY LOCATION' : 'KUALA LUMPUR'} HEAT INDEX
            </b>

            <span>
              {risk ? `${risk} Heat Risk` : 'Reading unavailable'}
            </span>
          </div>

          <div className="bigtemp">
            {weather?.feels_like_c ?? '—'}
            <small>°C</small>
          </div>

          <p>Heat index · how hot it feels outdoors</p>
          {!isAdmin && <div className="hp-risk-scale" aria-label="Risk level reference"><div className={risk==='Low'?'active':''}><i/><b>Low</b><small>≤ 32°C</small></div><div className={risk==='Moderate'?'active':''}><i/><b>Moderate</b><small>&gt;32–40°C</small></div><div className={risk==='High'?'active':''}><i/><b>High</b><small>&gt;40°C</small></div></div>}

          <div className="heatstats">
            <div>
              <small>Air temperature</small>
              <b>{weather ? `${weather.temperature_c}°C` : '—'}</b>
            </div>

            <div>
              <small>Humidity</small>
              <b>{weather ? `${weather.humidity}%` : '—'}</b>
            </div>

            <div>
              <small>Conditions</small>
              <b>{weather?.weather_description || 'Unavailable'}</b>
            </div>
          </div>

          <small className="lastread">
            {personal
              ? `My location · ${placeName}`
              : 'Kuala Lumpur'}
            {' · '}
            {weather?.observed_at ? forecastTime(weather.observed_at) + ' MYT' : 'Reading unavailable'}
          </small>



        </div>

        {!isAdmin && (
          <Panel title="What should I do now?" sub="Heat safety guidance">
            <h2>
              {risk === 'High'
                ? 'Reduce heat exposure'
                : risk === 'Moderate'
                  ? 'Take regular precautions'
                  : risk === 'Low'
                    ? 'Stay prepared'
                    : 'No current reading'}
            </h2>

            <p className="bodytext">
              {weather?.advice ||
                'Refresh the weather to load current conditions and guidance.'}
            </p>

            <ul className="guidelist">
              <li>✓ Drink water regularly</li>
              <li>✓ Take shade or indoor breaks</li>
              <li>✓ Check on vulnerable people</li>
              {risk === "High" && <li>✓ Move to a cooler indoor place and avoid strenuous activity</li>}
            </ul>
            <button className="btn secondary" onClick={()=>ctx.P("centres")}>Find cooling centres</button>
          </Panel>
        )}
      </div>

      {!personal && <HeatForecast isAdmin={isAdmin} />}

      {isAdmin && <><div className="sectionhead">
        <div>
          <h3>Risk level reference</h3>
          <p>Compare the current heat index with the system’s three risk levels.</p>
        </div>
      </div>

      <div className="riskrefs">
        <div>
          <b>🟢 Low</b>
          <strong>≤ 32°C</strong>
          <p>Stay hydrated and use sensible precautions.</p>
        </div>

        <div>
          <b>🟠 Moderate</b>
          <strong>&gt; 32°C – 40°C</strong>
          <p>
            Limit strenuous outdoor activity and take shade breaks.
          </p>
        </div>

        <div>
          <b>🔴 High</b>
          <strong>&gt; 40°C</strong>
          <p>Reduce exposure and move to a cooler place.</p>
        </div>
      </div></>}
    </div>
  );
}
