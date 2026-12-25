import {EXAMPLE} from './scenes';

export type Look = 'plain' | 'calm' | 'bold';

/** A crescent for the made-up "Luna & Co." */
function Moon() {
  return <svg className="leaf-logo" viewBox="0 0 20 20" fill="currentColor"><path d="M10.6 1a9 9 0 1 0 8.3 12.2A7.6 7.6 0 0 1 10.6 1Z"/></svg>;
}

export function Tick() {
  return <svg className="film-tick" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 10.5 8.4 14.4 15.5 6.4"/></svg>;
}

/** The made-up invoice in one of the three looks it takes during the film. */
export function Leaf({look}: {look: Look}) {
  return <div className={'leaf leaf-' + look}>
    <div className="leaf-head"><span className="leaf-sender">{look !== 'plain' && <Moon/>}{EXAMPLE.sender}</span><span>Invoice</span></div>
    <div className="leaf-to"><small>Bill to</small><b className="ink">{EXAMPLE.client}</b></div>
    <div className="leaf-row"><span className="ink">{EXAMPLE.item}<small>{EXAMPLE.detail}</small></span><b className="ink">{EXAMPLE.total}</b></div>
    <div className="leaf-total"><span>Total</span><b className="ink">{EXAMPLE.total}{look === 'plain' && <i className="leaf-marker"/>}</b></div>
    <i className="leaf-rule"/><i className="leaf-rule"/>
  </div>;
}
