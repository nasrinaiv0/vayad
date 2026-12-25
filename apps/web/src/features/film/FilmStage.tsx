import {BrandMark} from '../../components/ui/BrandMark';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {FOX} from './fox';
import {Leaf, Tick} from './Leaf';
import {ReminderPlan} from './ReminderPlan';
import {EXAMPLE, PLAN, type SceneId} from './scenes';

/** The message bar, with the example typed one letter at a time. */
function MessageBar() {
  return <div className="film-bar">
    <span className="film-typed">{Array.from(EXAMPLE.message, (letter, at) => <span key={at} style={{animationDelay: `${600 + at * 38}ms`}}>{letter}</span>)}</span>
    <span className="film-send"><DispatchMark mode="plane"/></span>
  </div>;
}

function FoxAndPlane() {
  return <>
    <img className="film-fox" src={FOX} width="640" height="640" alt="" decoding="sync"/>
    <span className="film-plane-in"><BrandMark size={96}/></span>
  </>;
}

/** What stands in front of or beside the sheet in each scene. The style scene needs nothing but the sheet. */
function Props({scene}: {scene: SceneId}) {
  switch (scene) {
    case 'open': return <FoxAndPlane/>;
    case 'write': return <MessageBar/>;
    case 'plan': return <ReminderPlan/>;
    case 'share': return <span className="film-pdf">PDF<Tick/></span>;
    case 'style': return null;
  }
}

/**
 * One continuous shot. The sheet never leaves the stage: the camera moves around it, it is written, restyled and
 * planned, and at the end it folds along its middle into the paper plane. What stood beside it in the scene before
 * (`from`) leaves while the camera moves on. Everything here is decoration, described by the scene's title and text,
 * and shows a made-up invoice.
 */
export function FilmStage({scene, from}: {scene: SceneId; from: SceneId}) {
  const folds = scene === 'plan' || scene === 'share';
  return <div className="film-set" aria-hidden="true" dir="ltr">
    <div className="film-drift"><div className="film-camera">
      {scene !== 'share' && <div className="film-sheet"><Leaf look="plain"/><Leaf look="calm"/><Leaf look="bold"/>
        {scene === 'plan' && <span className="film-paid" style={{animationDelay: `${PLAN.money}s`}}><Tick/>Paid</span>}
      </div>}
      {/* Ready one scene early, so the change from one sheet to two halves can't be seen. */}
      {folds && <div className="film-flight"><div className="film-fold">
        <div className="fold-half"><Leaf look="bold"/></div>
        <div className="fold-half"><Leaf look="bold"/></div>
      </div></div>}
    </div></div>
    {[from, scene].filter((one, at, all) => all.indexOf(one) === at).map(one => <div key={one} className="film-props" data-of={one} data-gone={one !== scene || undefined}><Props scene={one}/></div>)}
  </div>;
}
