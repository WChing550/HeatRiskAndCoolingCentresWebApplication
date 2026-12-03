// Place names for user-requested weather readings. Weather coordinates remain
// unchanged; a failed name lookup must never replace or reject a valid reading.
export function formatLocationName(data){
  const a=data?.address;
  if(data?.error||!a||typeof a!=='object'||Array.isArray(a))return null;
  const clean=v=>typeof v==='string'?v.trim().slice(0,120):'';
  const city=clean(a.city)||clean(a.town)||clean(a.village)||clean(a.municipality);
  const area=clean(a.neighbourhood)||clean(a.suburb)||clean(a.quarter)||clean(a.city_district)||clean(a.borough)||city||clean(a.county);
  const parts=[area,city||clean(a.county),clean(a.state)].filter(Boolean);
  const unique=parts.filter((v,i)=>parts.findIndex(p=>p.toLowerCase()===v.toLowerCase())===i);
  return unique.length?unique.join(', '):null;
}

export function createLocationResolver({fetchImpl=fetch,now=Date.now,
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
  endpoint=()=>process.env.WEATHER_GEOCODER_URL||'https://nominatim.openstreetmap.org/reverse',
  intervalMs=1100,maxPending=2}={}){
  const cache=new Map(),inflight=new Map();
  let chain=Promise.resolve(),nextStart=0,pending=0;
  return function resolveLocation(latitude,longitude){
    if(!Number.isFinite(latitude)||latitude< -90||latitude>90||!Number.isFinite(longitude)||longitude< -180||longitude>180)return Promise.resolve(null);
    const key=latitude.toFixed(3)+','+longitude.toFixed(3),hit=cache.get(key);
    if(hit&&hit.until>now())return Promise.resolve(hit.name);
    if(inflight.has(key))return inflight.get(key);
    // Avoid accumulating a long queue behind the optional place-name lookup.
    if(pending>=maxPending)return Promise.resolve(null);
    pending++;
    const job=chain.then(async()=>{
      let name=null;
      try{
        const wait=nextStart-now();if(wait>0)await sleep(wait);
        nextStart=now()+Math.max(1100,intervalMs);
        const url=new URL(typeof endpoint==='function'?endpoint():endpoint);
        url.search=new URLSearchParams({format:'jsonv2',addressdetails:'1',zoom:'14',layer:'address','accept-language':'en',lat:latitude.toFixed(3),lon:longitude.toFixed(3)});
        const response=await fetchImpl(url,{signal:AbortSignal.timeout(4500),headers:{
          Accept:'application/json','Accept-Language':'en',
          'User-Agent':'HeatSafeKL/1.0 (https://github.com/WChing550/HeatRiskAndCoolingCentresWebApplication)',
        }});
        if(response.ok)name=formatLocationName(await response.json());
      }catch{/* Keep the current weather available when geocoding is unavailable. */}
      cache.set(key,{name,until:now()+(name?86400000:300000)});
      if(cache.size>256)cache.delete(cache.keys().next().value);
      return name;
    });
    chain=job.catch(()=>{});
    const tracked=job.finally(()=>{pending--;inflight.delete(key);});
    inflight.set(key,tracked);return tracked;
  };
}
export const resolveWeatherLocation=createLocationResolver();
