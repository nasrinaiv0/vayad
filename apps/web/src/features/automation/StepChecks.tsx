import {useId, useRef} from 'react';
import {ArrowUp, Plus, Trash} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useDraft} from '../../lib/draft';
import {isMessage} from './planModel';
import {ACTIONS, checkCount, conditionLabel, describeCondition, PRESETS, RULE_LIMITS, sameCondition, toAction,
  type Action, type Clause, type Condition} from './ruleModel';

/** Answers that hold every message. A message planned for one of them would never go out. */
const HOLDS: Readonly<Record<string, string>> = {disputed: 'A dispute', reply: 'A reply', proof: 'A payment proof to check', answered: 'An answer to check'};
/** What "Money is owed and nobody answered" still leaves for the checks after it. */
const COVERED = ['partial', 'overdue', 'large', 'extension', 'unpaid'];
const presetOf = (when: Condition) => PRESETS.find(p => sameCondition(p.condition, when));

function ActionField({label, value, onChange}: {label: string; value: Action; onChange: (value: Action) => void}) {
  return <span className="field"><select aria-label={label} value={value} onChange={event => onChange(toAction(event.target.value, value))}>
    {ACTIONS.map(action => <option key={action.value} value={action.value}>{action.label}</option>)}
  </select></span>;
}

/** Say why a check may not do what it seems to, right below it. */
function hintFor(clauses: readonly Clause[], index: number): string {
  const {when, then} = clauses[index]!, id = presetOf(when)?.id ?? '';
  if (HOLDS[id] && isMessage(then)) return `${HOLDS[id]} holds every message, so this one won’t go out.`;
  const first = clauses.slice(0, index).map(clause => presetOf(clause.when)).find(p => p?.id === 'unpaid' || (p?.id === 'open' && COVERED.includes(id)));
  return first ? `“${first.label}” can match first. Move this up to check it earlier.` : '';
}

/** If, else if, else: the first check that is true decides, and only that one. `room` is what the whole plan has left. */
export function StepChecks({clauses, otherwise, room, onChange}: {
  clauses: readonly Clause[]; otherwise: Action; room: number; onChange: (clauses: Clause[], otherwise: Action) => void;
}) {
  const {draft: {currency}} = useDraft();
  const list = useRef<HTMLOListElement>(null), add = useRef<HTMLButtonElement>(null);
  const title = useId();
  const replace = (index: number, patch: Partial<Clause>) => onChange(clauses.map((c, i) => i === index ? {...c, ...patch} : c), otherwise);
  const free = PRESETS.find(p => checkCount(p.condition) <= room && !clauses.some(c => sameCondition(c.when, p.condition)));
  const full = clauses.length >= RULE_LIMITS.clauses;
  const focusAt = (index: number) => requestAnimationFrame(() =>
    (list.current?.querySelectorAll<HTMLSelectElement>('select[data-check]')[index] ?? add.current)?.focus());
  return <section className="step-checks" aria-labelledby={title}>
    <h3 id={title}>What it checks</h3>
    <p className="fine-print">The first one that is true decides. A paid invoice never gets a reminder.</p>
    <ol ref={list}>{clauses.map(({when, then}, i) => {
      const preset = presetOf(when), hint = hintFor(clauses, i);
      return <li key={i} className="step-check">
        <span className="branch-word">{i ? 'Else if' : 'If'}</span>
        <span className="field"><select data-check="" aria-label={`Check ${i + 1}`} value={preset?.id ?? 'own'} onChange={event => {
          const next = PRESETS.find(p => p.id === event.target.value);
          if (next) replace(i, {when: next.condition});
        }}>
          {/* A check made elsewhere stays exactly as it was approved until another one is chosen. */}
          {!preset && <option value="own">{describeCondition(when)}</option>}
          {PRESETS.map(p => <option key={p.id} value={p.id} disabled={p !== preset && (clauses.some(c => sameCondition(c.when, p.condition)) ||
            checkCount(p.condition) > room + checkCount(when))}>{conditionLabel(p, currency)}</option>)}
        </select></span>
        <ActionField label={`Check ${i + 1} action`} value={then} onChange={value => replace(i, {then: value})}/>
        <span className="step-check-tools">
          {i > 0 && <button type="button" className="icon-button" aria-label={`Move check ${i + 1} up`} onClick={() => {
            onChange(clauses.map((c, at) => at === i - 1 ? clauses[i]! : at === i ? clauses[i - 1]! : c), otherwise);
            focusAt(i - 1);
          }}><Icon as={ArrowUp} size={17}/></button>}
          <button type="button" className="icon-button" aria-label={`Remove check ${i + 1}`} onClick={() => {
            onChange(clauses.filter((_, at) => at !== i), otherwise);
            focusAt(i);
          }}><Icon as={Trash} size={16}/></button>
        </span>
        {hint && <p className="fine-print">{hint}</p>}
      </li>;
    })}</ol>
    <button ref={add} type="button" className="button add-check" disabled={full || !free} onClick={() => {
      if (!free) return;
      onChange([...clauses, {when: free.condition, then: 'request_review'}], otherwise);
      focusAt(clauses.length);
    }}><Icon as={Plus} size={17}/>Add a check</button>
    {(full || !free) && <p className="fine-print" role="status">{full ? `A step can hold up to ${RULE_LIMITS.clauses} checks. Remove one to add another.`
      : `This plan holds up to ${RULE_LIMITS.checks} checks. Remove one to add another.`}</p>}
    <div className="step-check"><span className="branch-word">{clauses.length ? 'Else' : 'Always'}</span>
      <ActionField label={clauses.length ? 'If nothing matches' : 'Every time'} value={otherwise} onChange={value => onChange([...clauses], value)}/></div>
  </section>;
}
