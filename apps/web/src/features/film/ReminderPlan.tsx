import type {CSSProperties} from 'react';
import {BellSoft, PlaySoft, PlusSoft} from '../../components/ui/SoftIcons';
import {Tick} from './Leaf';
import {PLAN, PLAN_STOPS, type PlanStop} from './scenes';
import './plan.css';

const seconds = (value: number) => `${value}s`;
const [, , paid, added] = PLAN_STOPS;
/** The two strokes beside a ringing bell, above the circle so that they clear the line, the sheet and the card. */
function Waves() {
  return <svg className="plan-waves" viewBox="-3 -3 6 6" fill="none" stroke="currentColor" strokeWidth=".24" strokeLinecap="round">
    <path d="M1.13-2A2.3 2.3 0 0 1 2-1.13"/><path d="M-1.13-2A2.3 2.3 0 0 0-2-1.13"/>
  </svg>;
}

/** Every number the stylesheet needs, so the picture and the clock can't disagree. */
const CLOCK = {
  '--line-at': seconds(PLAN.line), '--plus-at': seconds(PLAN.plus), '--press-at': seconds(PLAN.press), '--grow-at': seconds(PLAN.grows),
  '--preview-at': seconds(PLAN.preview), '--cancel-at': seconds(PLAN.cancels), '--fill': seconds(PLAN.fill), '--settle': seconds(PLAN.settle), '--ring': seconds(PLAN.ring),
  '--x': PLAN.x, '--r': PLAN.radius, '--light': PLAN.light, '--pill': PLAN.pill, '--from': paid.y, '--to': added.y,
} as CSSProperties;

function Stop({stop, after}: {stop: PlanStop; after: number}) {
  const {id, y, label, when, shows, run} = stop;
  const place = {'--y': y, '--gap': y - after, '--show-at': seconds(shows),
    ...run && {'--leave-at': seconds(run[0]), '--run': seconds(run[1] - run[0]), '--hit-at': seconds(run[1])}} as CSSProperties;
  const words = <><b>{label}</b><small>{when}</small></>;
  return <div className="plan-stop" data-stop={id} style={place}>
    {run && <><i className="plan-lit"/><i className="plan-light"/></>}
    <span className="plan-node">
      {id === 'paid' && <i className="plan-done"/>}
      <i className="plan-ring"/>
      {run && <><i className="plan-fill"/><span className="plan-icon">{id === 'paid' ? <Tick/> : <BellSoft/>}</span></>}
      {run && id !== 'paid' && <Waves/>}
    </span>
    {run ? <p className="plan-card">{words}</p>
      : <p className="plan-card"><b className="plan-dropped">{label}</b><small><span>{when}</span><span className="plan-cancelled">Cancelled</span></small></p>}
    {id === 'paid' && <p className="plan-card plan-paid">{words}</p>}
  </div>;
}

/** A plan in the shapes of the Automation page: a step is added with the plus, then the preview runs down the line. */
export function ReminderPlan() {
  return <div className="film-plan" style={CLOCK}>
    <i className="plan-line"/><i className="plan-line plan-more"/>
    <span className="plan-preview"><PlaySoft size={16}/>Preview</span>
    {PLAN_STOPS.map((stop, at) => <Stop key={stop.id} stop={stop} after={PLAN_STOPS[at - 1]?.y ?? PLAN.pill}/>)}
    <span className="plan-plus"><i className="plan-tap"/><PlusSoft size={22}/></span>
  </div>;
}
