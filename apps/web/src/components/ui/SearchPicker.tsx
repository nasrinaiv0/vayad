import {useDeferredValue, useId, useMemo, useState, type KeyboardEvent} from 'react';
import {ChevronDown} from 'lucide-react';
import {language, t} from '../../lib/i18n';
import {Dialog} from './Dialog';
import {PickerList, walkOptions} from './PickerList';
import {byLetter, matching, type PickerGroup, type PickerOption} from './pickerOptions';
import {Icon, SearchField} from './primitives';
import './picker.css';

export type {PickerOption} from './pickerOptions';

/** The current choice first, then what the person is likely to look for. */
function likely(options: readonly PickerOption[], value: string, first: readonly string[]): readonly PickerOption[] {
  return [...new Set([value, ...first])].flatMap(code => options.find(option => option.code === code) ?? []);
}

/**
 * A field that opens a searchable list. It finds a code or a name, and capitals and accents make no difference.
 * What can't be chosen stays in the list, with the reason.
 */
export function SearchPicker({label, value, options, onChange, hint, placeholder = t('Search'), disabled = false, first = [], letters = false, codes = true, quiet = false, shown}: {
  label: string; value: string; onChange: (code: string) => void; hint?: string; placeholder?: string; disabled?: boolean;
  /** A long list that takes a moment to make can be a function: it runs when the list opens. The field then needs `shown`. */
  options: readonly PickerOption[] | (() => readonly PickerOption[]);
  shown?: Pick<PickerOption, 'name' | 'lang'>;
  /** Codes to offer above the list, the likeliest first. */
  first?: readonly string[];
  /** Files the whole list under its first letters. */
  letters?: boolean;
  /** Whether people know these by their codes, like PHP. */
  codes?: boolean;
  /** For a field whose heading already says what it is. The label is still read out. */
  quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const current = shown ?? (typeof options === 'function' ? undefined : options.find(option => option.code === value));
  const chosen = current?.name ?? value;

  function choose(code: string) {
    onChange(code);
    setOpen(false);
  }
  return <div className="field">
    <span className={quiet ? 'visually-hidden' : 'field-label'} id={id + '-label'}>{label}</span>
    <button type="button" className="picker-field" aria-haspopup="dialog" aria-labelledby={id + '-label ' + id + '-value'}
      aria-describedby={hint ? id + '-hint' : undefined} disabled={disabled} onClick={() => setOpen(true)}>
      <span id={id + '-value'}>{codes && value && <b>{value}</b>}{chosen ? (!codes || chosen !== value) && <span lang={current?.lang}>{chosen}</span> : <span>{t('Not set')}</span>}</span>
      <Icon as={ChevronDown} size={17}/>
    </button>
    {hint && <span className="field-hint" id={id + '-hint'}>{hint}</span>}
    <Dialog open={open} onClose={() => setOpen(false)} title={label} size="sm">
      <Picker {...{label, value, options, placeholder, first, letters, codes}} onChoose={choose}/>
    </Dialog>
  </div>;
}

/** Lives only while the dialog is open, so it always starts without a search. */
function Picker({label, value, options: given, placeholder, first, letters, codes, onChoose}: {
  label: string; value: string; options: readonly PickerOption[] | (() => readonly PickerOption[]); placeholder: string; first: readonly string[]; letters: boolean; codes: boolean; onChoose: (code: string) => void;
}) {
  const options = useMemo(() => typeof given === 'function' ? given() : given, [given]);
  const [query, setQuery] = useState('');
  const typed = useDeferredValue(query).trim();
  const matches = useMemo(() => matching(options, typed), [options, typed]);
  const groups = useMemo<readonly PickerGroup[]>(() => {
    if (typed) return [{title: '', options: matches}];
    const top = likely(options, value, first);
    if (letters) return [{title: t('Suggested'), options: top}, ...byLetter(options, language().code)];
    return [{title: '', options: [...top, ...options.filter(option => !top.includes(option))]}];
  }, [options, value, first, letters, typed, matches]);
  function press(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) { walkOptions(event); return; }
    event.preventDefault();
    // Read from what was typed. The list on the screen can be one letter behind a fast hand.
    const best = query.trim() ? matching(options, query).find(option => !option.disabled) : undefined;
    if (best) onChoose(best.code);
  }
  return <div className={'picker' + (options.length > 8 ? ' picker-long' : '')} onKeyDown={press}>
    <SearchField label={placeholder} value={query} onChange={setQuery} placeholder={placeholder} autoFocus/>
    <p className="visually-hidden" role="status">{typed && t('{count, plural, =0 {No matches} one {# result} other {# results}}', {count: matches.length})}</p>
    {matches.length ? <PickerList key={typed} label={label} value={value} groups={groups} codes={codes} searching={typed !== ''} onChoose={onChoose}/>
      : <p className="muted-note picker-empty">{t('No matches for “{words}”. Try a shorter word.', {words: typed})}</p>}
  </div>;
}
