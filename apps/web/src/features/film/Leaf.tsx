import {EXAMPLE} from './scenes';

export type Look = 'plain' | 'calm' | 'bold';

const [name, ...rest] = EXAMPLE.sender.split(' ');

/** The first letter of the sample company. Its dot is the light that opens the app in the next scene. */
function Mark() {
  return <svg className="leaf-logo" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 17V4.4L12.6 17V9.6"/><circle cx="16" cy="4.2" r="2.7" fill="currentColor" stroke="none"/></svg>;
}

export function Tick() {
  return <svg className="film-tick" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 10.5 8.4 14.4 15.5 6.4"/></svg>;
}

/** The made-up invoice in one of the three looks it takes during the film. */
export function Leaf({look}: {look: Look}) {
  return <div className={'leaf leaf-' + look}>
    <div className="leaf-head"><span className="leaf-sender">{look !== 'plain' && <Mark/>}<span className="leaf-name">{name}<small>{rest.join(' ')}</small></span></span><span>Invoice</span></div>
    <div className="leaf-to"><small>Bill to</small><b className="ink">{EXAMPLE.client}</b></div>
    <div className="leaf-row"><span className="ink">{EXAMPLE.item}<small>{EXAMPLE.detail}</small></span><b className="ink">{EXAMPLE.total}</b></div>
    <div className="leaf-total"><span>Total</span><b className="ink">{EXAMPLE.total}{look === 'plain' && <i className="leaf-marker"/>}</b></div>
    <i className="leaf-rule"/><i className="leaf-rule"/>
  </div>;
}
