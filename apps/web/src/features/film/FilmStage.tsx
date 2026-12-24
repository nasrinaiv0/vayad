import {BrandMark} from '../../components/ui/BrandMark';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {EXAMPLE, type SceneId} from './scenes';

type Look = 'plain' | 'calm' | 'bold';

function Leaf({look}: {look: Look}) {
  return <div className={'leaf leaf-' + look}>
    <div className="leaf-head"><span className="leaf-sender">{look !== 'plain' && <i className="leaf-logo"/>}{EXAMPLE.sender}</span><span>Invoice</span></div>
    <div className="leaf-to"><small>Bill to</small><b className="ink">{EXAMPLE.client}</b></div>
    <div className="leaf-row"><span className="ink">{EXAMPLE.item}<small>{EXAMPLE.detail}</small></span><b className="ink">{EXAMPLE.total}</b></div>
    <div className="leaf-total"><span>Total</span><b className="ink">{EXAMPLE.total}</b></div>
    <i className="leaf-rule"/><i className="leaf-rule"/>
  </div>;
}

/** The message bar, with the example typed one letter at a time. */
function MessageBar() {
  return <div className="film-bar">
    <span className="film-typed">{Array.from(EXAMPLE.message, (letter, at) => <span key={at} style={{animationDelay: `${600 + at * 38}ms`}}>{letter}</span>)}</span>
    <span className="film-send"><DispatchMark mode="plane"/></span>
  </div>;
}

function Check() {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 10.5 8.4 14.4 15.5 6.4"/></svg>;
}

function ReminderPlan() {
  return <div className="film-plan">
    <span className="plan-line"/><span className="plan-dot"/>
    <div className="plan-stop"><i/><p>Due date<small>28 February</small></p></div>
    <div className="plan-stop"><i/><p>Remind<small>3 days late, still unpaid</small></p></div>
    <div className="plan-stop plan-end"><i><Check/></i><p>Stop<small>Paid in full</small></p></div>
  </div>;
}

/**
 * One continuous shot. The sheet never leaves the stage: the camera moves around it, it is written, restyled and
 * planned, and at the end it folds along its middle into the paper plane. Everything here is decoration, described
 * by the scene's title and text, and shows a made-up invoice.
 */
export function FilmStage({scene}: {scene: SceneId}) {
  return <div className="film-set" aria-hidden="true" dir="ltr">
    <div className="film-dolly" key={scene}>
      {scene === 'open' && <>
        <img className="film-fox" src="/fox/welcome.webp" width="640" height="640" alt="" decoding="async"/>
        <span className="film-plane-in"><BrandMark size={96}/></span>
      </>}
      {scene === 'share' && <span className="film-pdf">PDF<Check/></span>}
    </div>
    <div className="film-camera">
      {scene === 'share'
        ? <div className="film-flight"><div className="film-fold">
          <div className="fold-half"><Leaf look="bold"/></div>
          <div className="fold-half"><Leaf look="bold"/></div>
        </div></div>
        : <div className="film-sheet"><Leaf look="plain"/><Leaf look="calm"/><Leaf look="bold"/></div>}
    </div>
    {scene === 'write' && <MessageBar/>}
    {scene === 'plan' && <ReminderPlan/>}
  </div>;
}
