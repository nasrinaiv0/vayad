import {useId, type CSSProperties, type KeyboardEvent} from 'react';
import {Check} from 'lucide-react';
import {Icon} from './primitives';
import type {PickerGroup, PickerOption} from './pickerOptions';

const OPTION = 'button.picker-option:enabled';

/** Up and down walk through the options, from the search field and back to it. */
export function walkOptions(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const picker = event.currentTarget, options = [...picker.querySelectorAll<HTMLButtonElement>(OPTION)];
  const at = options.findIndex(option => option === event.target), field = picker.querySelector('input');
  const go = (next: HTMLElement | null | undefined) => { event.preventDefault(); next?.focus(); };
  if (event.key === 'ArrowDown') go(options[at + 1] ?? options.at(-1));
  else if (event.key === 'ArrowUp' && at >= 0) go(at === 0 ? field : options[at - 1]);
  else if (event.key === 'Home' && at >= 0) go(options[0]);
  else if (event.key === 'End' && at >= 0) go(options.at(-1));
}

function Row({option, current, codes, onChoose}: {option: PickerOption; current: boolean; codes: boolean; onChoose: (code: string) => void}) {
  return <li><button type="button" className="picker-option" disabled={option.disabled} aria-current={current || undefined} onClick={() => onChoose(option.code)}>
    {codes && <span className="picker-code">{option.code}</span>}
    <span className="picker-name"><span lang={option.lang}>{option.name}</span>{option.note && <> <small>{option.note}</small></>}</span>
    {current && <Icon as={Check} size={17}/>}
  </button></li>;
}

/** Every option is on the page, for screen readers and the keyboard. The browser only draws the groups in view. */
export function PickerList({label, value, groups, codes, searching, onChoose}: {
  label: string; value: string; groups: readonly PickerGroup[]; codes: boolean; searching: boolean; onChoose: (code: string) => void;
}) {
  const id = useId();
  return <div className={'picker-list' + (codes ? ' with-codes' : '') + (searching ? ' searching' : '')}>
    {groups.map(({title, options}, at) => <section key={at + title} className="picker-group" style={{'--rows': options.length} as CSSProperties}>
      {title && <h3 id={`${id}-${at}`}>{title}</h3>}
      <ul {...(title ? {'aria-labelledby': `${id}-${at}`} : {'aria-label': label})}>
        {options.map(option => <Row key={option.code} option={option} current={option.code === value} codes={codes} onChoose={onChoose}/>)}</ul>
    </section>)}
  </div>;
}
