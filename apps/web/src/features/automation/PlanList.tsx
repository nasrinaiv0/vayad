import {CircleCheck, FolderOpen, MessageCircle, Plus, Users} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import {channelLabel} from './channels';
import type {MapStep, PlanShape} from './mapShape';
import {mainAction} from './planModel';
import type {MapActions} from './CollectionMap';
import {dateLabel, labelFor} from './ruleModel';
import {StepMenu, type StepCommand} from './StepMenu';

/** The same plan as one list: easier to read aloud, with a keyboard, or when you just prefer lists. */
export function PlanList({shape, own, folders, people, editable, busy, problems, on, onCommand}: {
  shape: PlanShape; own: boolean; folders: string; people: string; editable: boolean; busy: boolean; problems: ReadonlyMap<number, readonly string[]>;
  on: MapActions; onCommand: (command: StepCommand, index: number) => void;
}) {
  const steps = [...shape.dates, shape.due, ...shape.after];
  return <div className="plan-list" inert={busy}>
    <button type="button" className="plan-row" aria-haspopup="dialog" onClick={on.folders}><span className="plan-dot"><Icon as={FolderOpen} size={17}/></span><span><strong>{own ? 'Invoices' : 'Invoice folders'}</strong><small>{folders || 'Not chosen yet'}</small></span></button>
    <button type="button" className="plan-row" aria-haspopup="dialog" onClick={() => on.clients('people')}><span className="plan-dot"><Icon as={Users} size={17}/></span><span><strong>{own ? 'Clients' : 'Clients and groups'}</strong><small>{people || 'Not chosen yet'}</small></span></button>
    <ol aria-label="Steps in order">{steps.map((item, i) => <li key={item.key}>
      {editable && <AddRow label={i ? `Add a step before ${item.step.name}` : 'Add a first step'} onAdd={() => on.add(item.index)}/>}
      <div className="plan-item">
        <button type="button" className="plan-row" data-step={item.key} data-problem={problems.has(item.index) || undefined} aria-haspopup="dialog" onClick={() => on.step(item.index)}>
          <span className="plan-dot">{i + 1}</span><StepWords item={item} own={own} shape={shape} problems={problems.get(item.index)}/></button>
        {editable && <StepMenu name={item.step.name} first={i === 0} last={i === steps.length - 1} onCommand={command => onCommand(command, item.index)}/>}
      </div>
    </li>)}</ol>
    {editable && <AddRow label="Add a step at the end" onAdd={() => on.add(steps.length)}/>}
    <EndRow icon={CircleCheck} label="Paid in full" text={shape.thanks ? 'Reminders stop. The client gets a thank-you.' : 'Reminders stop.'} onOpen={() => editable && !own ? on.add('paid') : on.outcome('paid')}/>
    <EndRow icon={MessageCircle} label="Needs review" text={own ? 'You read the answer, then pause or continue.' : 'Reminders are held.' + (shape.answer ? ` Then: ${labelFor(shape.answer).toLowerCase()}.` : '')} onOpen={() => editable && !own ? on.add('answered') : on.outcome('review')}/>
  </div>;
}

function AddRow({label, onAdd}: {label: string; onAdd: () => void}) {
  return <button type="button" className="plan-add" aria-haspopup="dialog" aria-label={label} title={label} onClick={onAdd}><span><Icon as={Plus} size={14}/></span></button>;
}

function EndRow({icon, label, text, onOpen}: {icon: IconType; label: string; text: string; onOpen: () => void}) {
  return <button type="button" className="plan-row" aria-haspopup="dialog" onClick={onOpen}><span className="plan-dot"><Icon as={icon} size={17}/></span><span><strong>{label}</strong><small>{text}</small></span></button>;
}

function StepWords({item, own, shape, problems}: {item: MapStep; own: boolean; shape: PlanShape; problems: readonly string[] | undefined}) {
  const {step, branches} = item;
  // The name of an own reminder is its day.
  if (own) return <span><strong>{step.name}</strong><small>{channelLabel(step.channel ?? 'email')}</small></span>;
  return <span><strong>{step.name}</strong>
    <small>{dateLabel(step.schedule)} · {step.schedule.local_time}{!branches.length && ' · ' + labelFor(mainAction(step, shape.answer))}{step.channel && ' · ' + channelLabel(step.channel)}</small>
    {branches.map((branch, i) => <small key={i} className="plan-branch"><b>{branch.word}</b> {branch.word === 'Else' ? '' : branch.full + ': '}{labelFor(branch.action)}</small>)}
    {problems?.map(problem => <small key={problem} className="plan-problem">{problem}</small>)}
  </span>;
}
