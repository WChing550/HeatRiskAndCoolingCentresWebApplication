import React, { useEffect, useMemo, useState } from 'react';
import { LocateFixed, RefreshCw, MapPin } from 'lucide-react';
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
  const visible = points.filter(p => Number(p.horizon_hours) <= windowHours);
  const peak = visible.reduce((a, p) => !a || Number(p.feels_like_c) > Number(a.feels_like_c) ? p : a, null);
  const chart = useMemo(() => ({
    labels: visible.map(p => forecastTime(p.target_at)),
    datasets: [
      { label: 'Predicted heat index °C', data: visible.map(p => Number(p.feels_like_c)), borderColor: dark ? '#ffba83' : '#ce6a34', backgroundColor: dark ? '#ffba831c' : '#e9a16820', fill: true, tension: .25, pointRadius: windowHours > 24 ? 1.5 : 3 },
      { label: 'Predicted air temperature °C', data: visible.map(p => Number(p.temperature_c)), borderColor: dark ? '#88dcd2' : '#6488a8', tension: .25, pointRadius: windowHours > 24 ? 1 : 2 },
    ],
  }), [data, windowHours, dark]);
  const color = dark ? '#dce5f4' : '#506675', grid = dark ? '#3c465a' : '#e1e7eb';
  return <section className="panel heat-forecast" aria-label="Kuala Lumpur heat index forecast">
    <header className="panelhead"><div><small className="eyebrow">LOOK AHEAD · KUALA LUMPUR</small><h3>Upcoming heat forecast</h3><p>{data?.stale ? `${points.length} upcoming hourly estimates from the previous forecast.` : 'Hourly heat index estimates for the next 72 hours.'}</p></div><span className="pill draft" title={data?.batch ? `Generated ${forecastTime(data.batch.issued_at)} MYT${data.stale ? '; awaiting a new update' : ''}` : undefined} aria-label={data?.stale ? `Previous forecast, generated ${forecastTime(data.batch.issued_at)} MYT; awaiting a new update` : undefined}>{data?.stale ? 'Previous forecast' : 'ML forecast estimate'}</span></header>
    {points.length ? <>
      <div className="forecast-choices" role="group" aria-label="Forecast window">{[24, 48, 72].map(h => {
        const p = points.filter(p => Number(p.horizon_hours) <= h && p.feels_like_c != null).reduce((a,p)=>!a || Number(p.feels_like_c)>Number(a.feels_like_c)?p:a,null);
        return <button key={h} type="button" className={'forecast-choice' + (windowHours === h ? ' selected' : '')} aria-pressed={windowHours === h} onClick={() => setWindowHours(h)}>
          <span>Next {h} hours</span><strong>{p ? number(p.feels_like_c) + '°C' : '—'}</strong><small>{p ? 'Peak: ' + forecastTime(p.target_at) + ' MYT' : 'Estimate unavailable'}</small>{p && <span className={'pill ' + p.risk_level} aria-label={`${p.risk_level} Heat Risk within ${h} hours`}>{p.risk_level} Heat Risk</span>}
        </button>;
      })}</div>
      {peak && <div className="forecast-peak"><div><small>HIGHEST IN THIS {windowHours}-HOUR WINDOW</small><b>{number(peak.feels_like_c)}°C · {forecastTime(peak.target_at)} MYT</b></div><span className={'pill ' + peak.risk_level}>{peak.risk_level} Heat Risk</span></div>}
      <div className="forecast-plot"><Line data={chart} aria-label="Predicted heat index and air temperature by hour" role="img" options={{ responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { position: 'bottom', labels: { color, boxWidth: 14, padding: 18 } }, tooltip: { callbacks: { afterBody: items => visible[items[0]?.dataIndex] ? visible[items[0].dataIndex].risk_level + ' Heat Risk' : '' } } },
        scales: { x: { grid: { display: false }, ticks: { color, maxTicksLimit: 4, maxRotation: 0, callback: (_value, i) => visible[i] ? [new Date(visible[i].target_at).toLocaleDateString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short' }), new Date(visible[i].target_at).toLocaleTimeString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', hour: 'numeric', hour12: true })] : '' }, title: { display: true, text: 'Malaysia time', color } }, y: { grid: { color: grid }, ticks: { color }, title: { display: true, text: '°C', color } } } }} /></div>
      <p className="hp-explain">The orange line shows how hot it is predicted to feel; the blue line shows air temperature. Higher values mean hotter-feeling conditions. Cards show the highest available estimate within each forecast window, measured from the forecast issue time.</p><details className="forecast-hour-details"><summary>View all {visible.length} hourly estimates</summary><div className="forecast-hour-grid">{visible.map(p => <article key={p.horizon_hours}><time dateTime={p.target_at}>{forecastTime(p.target_at)} MYT</time><b>{number(p.feels_like_c)}°C <span className={'pill ' + p.risk_level}>{p.risk_level} Heat Risk</span></b><small>Air {number(p.temperature_c)}°C · Humidity {Math.round(Number(p.humidity))}%</small></article>)}</div></details>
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

      <div className="sectionhead">
        <div>
          <h3>Risk level reference</h3>
          <p>Compare the current heat index with the system’s three risk levels.</p>
        </div>
      </div>

      <details className="data-credits"><summary>Data sources</summary><p>Weather data: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · CC BY 4.0. Place data: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a>.</p></details>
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
      </div>
    </div>
  );
}