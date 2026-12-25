import {Fragment, useRef, useState} from 'react';
import {ChevronDown, ChevronUp, Pencil, Plus, Trash} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {MAX_METHODS, type PaymentMethod} from '../design/scan';
import {CodeFacts, CodePicture} from './CodeField';
import {MethodForm} from './MethodForm';
import './payments.css';

export interface PaymentMethodsEditorProps {
  value: readonly PaymentMethod[];
  /** Always a complete, valid list of at most three methods. */
  onChange: (next: PaymentMethod[]) => void;
  disabled?: boolean;
}

type Open = {kind: 'closed'} | {kind: 'new'} | {kind: 'edit'; index: number};
interface Removed { method: PaymentMethod; index: number }

/** Up to three ways to be paid, each with a name, details and an optional QR code. */
export function PaymentMethodsEditor({value, onChange, disabled = false}: PaymentMethodsEditorProps) {
  const [open, setOpen] = useState<Open>({kind: 'closed'});
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [moved, setMoved] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const editing = open.kind === 'edit' ? value[open.index] ?? null : null;
  /** The keyboard stays with the method it changed, once the new list is on the page. */
  const focusOn = (index: number, part: 'edit' | 'up' | 'down') => requestAnimationFrame(() =>
    list.current?.children[index]?.querySelector<HTMLElement>(`[data-part=${part}]`)?.focus());

  function save(method: PaymentMethod) {
    onChange(open.kind === 'edit' ? value.map((old, i) => i === open.index ? method : old) : [...value, method].slice(0, MAX_METHODS));
    setRemoved(null);
    setOpen({kind: 'closed'});
    focusOn(open.kind === 'edit' ? open.index : value.length, 'edit');
  }
  function remove(index: number) {
    const method = value[index];
    if (!method) return;
    setMoved('');
    setRemoved({method, index});
    onChange(value.filter((_, i) => i !== index));
  }
  function restore({method, index}: Removed) {
    setRemoved(null);
    onChange([...value.slice(0, index), method, ...value.slice(index)].slice(0, MAX_METHODS));
    focusOn(index, 'edit');
  }
  function move(index: number, by: 1 | -1) {
    const to = index + by, method = value[index];
    if (!method || to < 0 || to >= value.length) return;
    const next = value.filter((_, i) => i !== index);
    next.splice(to, 0, method);
    setRemoved(null);
    setMoved(`${method.name} is now ${to + 1} of ${value.length}.`);
    onChange(next);
    focusOn(to, by < 0 ? 'up' : 'down');
  }

  return <div className="payment-methods">
    {value.length > 0 && <ol ref={list} className="payment-list" aria-label="Payment methods">
      {value.map((method, index) => <MethodCard key={index} method={method} index={index} count={value.length} disabled={disabled}
        onEdit={() => setOpen({kind: 'edit', index})} onRemove={() => remove(index)} onMove={by => move(index, by)}/>)}
    </ol>}
    <div role="status" className="payment-status">
      {moved && <span className="visually-hidden">{moved}</span>}
      {removed && <Fragment key={removed.method.name + removed.index}><span>{removed.method.name} removed.</span><button type="button" autoFocus className="link-button" disabled={disabled} onClick={() => restore(removed)}>Undo</button></Fragment>}
    </div>
    {value.length < MAX_METHODS
      ? <button type="button" className="button secondary block" disabled={disabled} onClick={() => setOpen({kind: 'new'})}><Icon as={Plus} size={18}/>{value.length ? 'Add another' : 'Add a payment method'}</button>
      : <p className="fine-print">Three is the most one invoice can show.</p>}
    <p className="fine-print">Clients pay you directly. Vayad prints your codes and never handles the money.</p>
    {(open.kind === 'new' || editing) && <MethodForm key={open.kind === 'edit' ? open.index : 'new'} method={editing} onSave={save} onClose={() => setOpen({kind: 'closed'})}/>}
  </div>;
}

function MethodCard({method, index, count, disabled, onEdit, onRemove, onMove}: {
  method: PaymentMethod; index: number; count: number; disabled: boolean; onEdit: () => void; onRemove: () => void; onMove: (by: 1 | -1) => void;
}) {
  const {name, details, code} = method;
  // Not `disabled` at the ends of the list: that would drop the keyboard focus after the last step.
  const step = (by: 1 | -1) => {
    const end = by < 0 ? index === 0 : index === count - 1;
    return <button type="button" data-part={by < 0 ? 'up' : 'down'} className="icon-button" aria-label={`Move ${name} ${by < 0 ? 'up' : 'down'}`} aria-disabled={end || undefined} disabled={disabled}
      onClick={() => onMove(by)}><Icon as={by < 0 ? ChevronUp : ChevronDown} size={20}/></button>;
  };
  return <li className="payment-card">
    <div className="payment-said">
      {code && <CodePicture code={code} name={name}/>}
      <div className="payment-words"><strong>{name}</strong>{details && <p>{details}</p>}{code && <CodeFacts code={code}/>}</div>
    </div>
    <div className="payment-actions">
      <button type="button" data-part="edit" className="button ghost small" aria-label={`Edit ${name}`} disabled={disabled} onClick={onEdit}><Icon as={Pencil} size={16}/>Edit</button>
      {count > 1 && <>{step(-1)}{step(1)}</>}
      <button type="button" className="icon-button" aria-label={`Remove ${name}`} disabled={disabled} onClick={onRemove}><Icon as={Trash} size={18}/></button>
    </div>
  </li>;
}
