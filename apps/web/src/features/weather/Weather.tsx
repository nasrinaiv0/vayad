import {createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {Toggle} from '../../components/ui/primitives';
import {beforeLock} from '../../lib/deviceRecords';
import {android} from '../../utils/android';
import {followWeather, type Sky, type WeatherFailure} from './forecast';
import './weather.css';

type Status = Sky | 'off' | 'loading' | WeatherFailure;
const labels:Record<Status,string> = {
  off:'Off', loading:'Checking local conditions…', denied:'Location access is off. The default background is active.',
  unavailable:'Weather unavailable. The default background is active.',
  clear:'Sunny', cloud:'Cloudy', rain:'Rain', snow:'Snow', night:'Clear night', storm:'Stormy',
};
const Context = createContext<{status:Status; change:(enable:boolean)=>void}>({status:'off', change:()=>{}});
const enabled = (status:Status) => !['off','denied','unavailable'].includes(status);
export function useWeather() {
  const {status,change} = useContext(Context);
  return {status,change,active:enabled(status)};
}

/** Mounted inside the verified account. No coordinates or opt-in in preferences or account records. */
export function WeatherProvider({children}:{children:ReactNode}) {
  const [status,setStatus] = useState<Status>('off');
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(()=>{
    const reset = () => { request.current?.abort(); setStatus('off'); };
    const remove = beforeLock(reset);
    window.addEventListener('pagehide',reset);
    return () => {
      request.current?.abort();
      window.removeEventListener('pagehide',reset);
      remove();
    };
  },[]);
  function change(enable:boolean) {
    request.current?.abort();
    if (!enable) { setStatus('off'); return; }
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    const fail = (reason:WeatherFailure) => {
      if (signal.aborted) return;
      controller.abort();
      setStatus(reason);
    };
    setStatus('loading');
    void followWeather(signal,setStatus,fail).catch(error=>fail(error === 'denied' ? 'denied' : 'unavailable'));
  }
  return <Context.Provider value={{status,change}}>
    {enabled(status) && status !== 'loading' && <div className="weather-scene" data-sky={status} aria-hidden="true"/>}
    {children}
  </Context.Provider>;
}

const disclosure = 'For a weather background, Vayad shares your approximate location (rounded to 0.1°) and IP address with MET Norway. MET Norway logs both.';
export function WeatherSetting() {
  const {status,change,active} = useWeather();
  return <div className="card panel-card weather-setting">
    <p id="weather-info">{disclosure} {android && 'Android asks for approximate location only while you use the app.'}</p>
    <ul className="toggle-list"><li><span>Local weather</span>
      <Toggle label="Local weather" checked={active} onChange={change} description={disclosure}/>
    </li></ul>
    <p className="fine-print" role="status">{status === 'off' ? '' : labels[status]}{status === 'denied' && android && ' You can change this in Android settings.'}</p>
    <p className="fine-print">Vayad keeps no location history. Reloading, switching accounts or signing out turns weather off.</p>
    <p className="fine-print">Vayad turns forecasts from <a href="https://api.met.no/" target="_blank" rel="noopener noreferrer">MET Norway</a> into backgrounds. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · <a href="https://api.met.no/doc/TermsOfService" target="_blank" rel="noopener noreferrer">Weather terms</a></p>
  </div>;
}
