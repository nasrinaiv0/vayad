import {android, androidWeather} from '../../utils/android';

export type Sky = 'clear' | 'cloud' | 'rain' | 'snow' | 'night' | 'storm';
export type WeatherFailure = 'denied' | 'unavailable';
type Entry = {time:unknown;symbol:unknown};
type Batch = {state:'ready';forecasts:Entry[]; refreshAfter:number};
type Forecast = {time:number;sky:Sky};
const HOUR = 3600000;
const INTERVAL = 3 * HOUR;
const NO_FORECAST = 'Weather unavailable';

function sky(symbol:unknown):Sky {
  if (typeof symbol !== 'string') throw new Error(NO_FORECAST);
  const base = symbol.replace(/_(day|night|polartwilight)$/, '');
  if (base === 'fair' || base === 'clearsky') return symbol.endsWith('_night') ? 'night' : 'clear';
  if (['cloudy','partlycloudy','fog'].includes(base)) return 'cloud';
  if (!/^(light|heavy|lights)?(snow|sleet|rain)(showers)?(andthunder)?$/.test(base)) throw new Error(NO_FORECAST);
  if (base.endsWith('andthunder')) return 'storm';
  return base.includes('rain') ? 'rain' : 'snow';
}

function hours(entries:Entry[]):Forecast[] {
  const points:Forecast[] = [];
  for (const {time,symbol} of entries.slice(0,24)) {
    // A lone untimed summary can be shown now, never as a future prediction.
    const at = time === undefined && entries.length === 1 ? Date.now() :
      typeof time === 'string' ? Date.parse(time) : NaN;
    if (!Number.isFinite(at) || (points.length && at <= points.at(-1)!.time)) throw new Error(NO_FORECAST);
    points.push({time:at,sky:sky(symbol)});
  }
  if (!points.length) throw new Error(NO_FORECAST);
  return points;
}

function approximateArea():Promise<string> {
  return new Promise((resolve,reject)=>{
    navigator.geolocation.getCurrentPosition(({coords:{latitude,longitude}})=>{
      if (!Number.isFinite(latitude) || Math.abs(latitude)>90 || !Number.isFinite(longitude) || Math.abs(longitude)>180) {
        reject(new Error(NO_FORECAST));
        return;
      }
      resolve(new URLSearchParams({lat:latitude.toFixed(1),lon:longitude.toFixed(1)}).toString());
    },error=>reject(error.code === 1 ? 'denied' : 'unavailable'),{maximumAge:900000,timeout:10000,enableHighAccuracy:false});
  });
}

async function webForecast(query:string,signal:AbortSignal):Promise<Batch> {
  // A simple GET lets the browser supply Origin and cache responses. Never forward location on a redirect.
  const response = await fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?'+query,{
    signal, credentials:'omit', referrerPolicy:'origin', redirect:'error',
  });
  if (response.status !== 200) throw new Error(NO_FORECAST);
  const expires = Date.parse(response.headers.get('Expires') ?? '');
  const times = (await response.json()).properties.timeseries;
  if (!Array.isArray(times)) throw new Error(NO_FORECAST);
  const forecasts = times.slice(0,24).map(({time,data})=>({
    time, symbol:(data.next_1_hours ?? data.next_6_hours)?.summary?.symbol_code,
  }));
  return {state:'ready',forecasts,refreshAfter:Number.isFinite(expires) ? expires-Date.now() : INTERVAL};
}

/** A single opt-in. Only a rounded query or a native session survives the first reading. */
export async function followWeather(signal:AbortSignal, show:(sky:Sky)=>void, fail:(reason:WeatherFailure)=>void) {
  let query = '';
  let permission:PermissionStatus|undefined;
  const revoked = () => { if (!signal.aborted) fail('denied'); };
  const checkPermission = () => { if (permission && permission.state !== 'granted') revoked(); };
  if (android) {
    // A missing native bridge cannot fall through to Capacitor's fine-location prompt.
    const bridge = androidWeather;
    if (!bridge?.forecast || !bridge.cancel) throw new Error(NO_FORECAST);
    signal.addEventListener('abort',()=>void bridge.cancel().catch(()=>{}),{once:true});
    window.addEventListener('vayadWeatherRevoked',revoked,{signal});
  } else {
    query = await approximateArea();
    signal.throwIfAborted();
    try {
      permission = await navigator.permissions.query({name:'geolocation'});
      permission.addEventListener('change',checkPermission,{signal});
    } catch { permission = undefined; }
  }
  signal.throwIfAborted();

  let timer:number|undefined;
  let forecasts:Forecast[] = [];
  let nextRequest = 0;
  let reading = false;
  const refresh = async () => {
    clearTimeout(timer);
    checkPermission();
    if (signal.aborted || document.hidden || reading) return;
    const initial = !forecasts.length;
    if (Date.now() >= nextRequest && (initial || android || permission)) {
      reading = true;
      const timeout = window.setTimeout(()=>fail('unavailable'), android ? 60000 : 9000);
      try {
        const batch = android ? await androidWeather!.forecast({initial}) : await webForecast(query,signal);
        if (signal.aborted) return;
        if (batch.state !== 'ready') return fail(batch.state === 'denied' ? 'denied' : 'unavailable');
        if (!Number.isFinite(batch.refreshAfter)) throw new Error(NO_FORECAST);
        forecasts = hours(batch.forecasts);
        // Use cached hourly forecasts between network reads and stagger refreshes across devices.
        nextRequest = Date.now() + Math.max(INTERVAL,batch.refreshAfter) + Math.random()*300000;
        if (!android && !permission) { nextRequest = Infinity; query = ''; }
      } catch { if (!signal.aborted) fail('unavailable'); return; }
      finally { clearTimeout(timeout); reading = false; }
    }
    const now = Date.now();
    const next = forecasts.findIndex(point=>point.time>now);
    const current = forecasts[next < 0 ? forecasts.length-1 : next-1];
    if (!current || now-current.time >= 6*HOUR) return fail('unavailable');
    show(current.sky);
    const wake = Math.min(forecasts[next]?.time ?? Infinity, nextRequest, current.time + 6*HOUR);
    timer = window.setTimeout(()=>void refresh(),Math.max(1,wake-now));
  };
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  document.addEventListener('visibilitychange',()=>void refresh(),{signal});
  await refresh();
}
