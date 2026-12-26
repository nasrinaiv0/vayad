import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {Toggle} from '../../components/ui/primitives';
import './weather.css';

type Sky = 'clear' | 'cloud' | 'rain' | 'snow' | 'night' | 'storm';
type Status = Sky | 'off' | 'loading' | 'denied' | 'unavailable';
const labels:Record<Status,string> = {
  off:'Off', loading:'Checking local conditions…', denied:'Location access is off. The default background is active.',
  unavailable:'Weather unavailable. The default background is active.',
  clear:'Sunny', cloud:'Cloudy', rain:'Rain', snow:'Snow', night:'Clear night', storm:'Stormy',
};
const Context = createContext<{status:Status; change:(enable:boolean)=>void}>({status:'off', change:()=>{}});
function sky(symbol:unknown):Sky {
  if (typeof symbol !== 'string') throw new Error('No forecast');
  if (symbol.includes('thunder')) return 'storm';
  if (/snow|sleet/.test(symbol)) return 'snow';
  if (symbol.includes('rain')) return 'rain';
  if (/cloud|fog/.test(symbol)) return 'cloud';
  if (!/^(clearsky|fair)(_|$)/.test(symbol)) throw new Error('Unknown forecast');
  return symbol.endsWith('_night') ? 'night' : 'clear';
}

/** Page-lifetime opt-in. No coordinates or location permission flags in account or device storage. */
export function WeatherProvider({children}:{children:ReactNode}) {
  const [status,setStatus] = useState<Status>('off');
  const request = useRef<AbortController | null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  function change(enable:boolean) {
    request.current?.abort();
    if (!enable) { setStatus('off'); return; }
    if (!navigator.geolocation) { setStatus('unavailable'); return; }
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    setStatus('loading');
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if (signal.aborted) return;
      const query = new URLSearchParams({lat:coords.latitude.toFixed(1),lon:coords.longitude.toFixed(1)});
      // Use one forecast if the browser cannot monitor permission. Never schedule another
      // request with cached coordinates after permission has changed or become unknown.
      let permission: PermissionStatus | undefined;
      const revoked = () => {
        if (!signal.aborted && permission?.state !== 'granted') {
          controller.abort();
          setStatus('denied');
        }
      };
      const refresh = async () => {
        if (permission) revoked();
        if (signal.aborted) return;
        if (document.hidden) {
          document.addEventListener('visibilitychange', () => void refresh(), {once:true,signal});
          return;
        }
        const timeout = window.setTimeout(()=>{setStatus('unavailable'); controller.abort();},9000);
        try {
          const response = await fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?' + query,{
            signal, credentials:'omit', referrerPolicy:'origin', redirect:'follow',
          });
          if (!response.ok) throw new Error('No forecast');
          const data = (await response.json()).properties.timeseries[0].data;
          const condition = sky((data.next_1_hours ?? data.next_6_hours)?.summary?.symbol_code);
          if (signal.aborted) return;
          setStatus(condition);
          if (!permission) return;
          const timer = window.setTimeout(()=>void refresh(), 60*60*1000);
          signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
        } catch { if (!signal.aborted) setStatus('unavailable'); }
        finally { clearTimeout(timeout); }
      };
      void (async () => {
        try {
          permission = await navigator.permissions.query({name:'geolocation'});
          if (signal.aborted) return;
          permission.addEventListener('change', revoked, {signal});
        } catch { permission = undefined; }
        await refresh();
      })();
    },error=>{ if (!signal.aborted) setStatus(error.code === 1 ? 'denied' : 'unavailable'); },
    {maximumAge:900000,timeout:10000,enableHighAccuracy:false});
  }
  const active = !['off','loading','denied','unavailable'].includes(status);
  return <Context.Provider value={{status,change}}>
    {active && <div className="weather-scene" data-sky={status} aria-hidden="true"/>}
    {children}
  </Context.Provider>;
}

export function WeatherSetting() {
  const {status,change} = useContext(Context);
  return <div className="card panel-card">
    <ul className="toggle-list"><li><span>Local weather</span>
      <Toggle label="Local weather" checked={!['off','denied','unavailable'].includes(status)} onChange={change} description="Uses your approximate location with MET Norway until reload or logout."/>
    </li></ul>
    <p className="fine-print" id="weather-info">For hourly backgrounds your browser shares your IP and location rounded to 0.1° with <a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">MET Norway</a>. Vayad keeps no location history. Reloading or signing out turns weather off.</p>
    <p className="fine-print">Based on data from <a href="https://api.met.no/" target="_blank" rel="noopener noreferrer">MET Norway</a>, licensed under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Vayad turns the forecast into a simplified background.</p>
    <p className="fine-print" role="status">{status === 'off' ? '' : labels[status]}</p>
  </div>;
}
