import type {components} from '../../schema';
import type {People} from './MapPeople';
import type {Wire} from './mapLayout';
import type {PlanShape} from './mapShape';
import type {Outcome} from './WorkflowPreview';

interface LineProps {
  wires: readonly Wire[]; shape: PlanShape; people: People; path: Outcome | undefined;
  results: components['schemas']['SimulatedStep'][] | undefined; matched: string | undefined;
}
const STAGES = [0, 1, 2, 3, 4, 5, 6] as const;
const PATHS: readonly Outcome[] = ['paid', 'review', 'outstanding'];

/** All lines in one drawing behind the boxes. A moving light follows the way the tested invoice takes. */
export function MapLines({wires, shape, people, path, results, matched}: LineProps) {
  const runs = (index: number | undefined) => !!results?.some(s => s.step_index === index && !s.blocked_by_safety);
  // A step with branches sends one line down from each of them.
  const leaving = shape.dates.flatMap(item => Array.from({length: Math.max(1, item.branches.length)}, () => item.index));
  const included = (i: number) => {
    if (!path) return false;
    const person = people.shown[i];
    return matched ? person?.id === matched && !person.group : i < (people.shown.length || people.columns);
  };
  const lit = ({stage, index}: Wire) => {
    if (stage === 1) return runs(shape.dates[index]?.index);
    if (stage === 2) return runs(leaving[index]);
    if (stage === 3 || stage === 4) return included(index);
    return stage === 5 && path === PATHS[index];
  };
  return <svg className="map-lines" aria-hidden="true">
    {STAGES.map(stage => <g key={stage} data-stage={stage} className={stage && stage < 6 ? 'map-wires' : 'map-extra'}>
      {wires.filter(wire => wire.stage === stage).map(wire => <g key={wire.id}>
        <path d={wire.d}/>
        {lit(wire) && <path className="map-pulse" d={wire.d} pathLength={100}/>}
      </g>)}
    </g>)}
  </svg>;
}
