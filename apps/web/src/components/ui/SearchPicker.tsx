import {useDeferredValue, useId, useMemo, useState} from 'react';
import {Check, ChevronDown} from 'lucide-react';
import {Dialog} from './Dialog';
import {Icon, SearchField} from './primitives';

export interface PickerOption { code: string; name: string; note?: string; disabled?: boolean }

const VISIBLE_LIMIT = 80;

/**
 * A field that opens a searchable list (code and label pairs). Matches code or name, case and accent
 * insensitive. Unavailable entries stay findable but cannot be chosen, with the reason shown.
 */
export function SearchPicker({label, value, options, onChange, hint, placeholder = 'Search', disabled = false}: {
  label: string; value: string; options: readonly PickerOption[]; onChange: (code: string) => void;
  hint?: string; placeholder?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const listId = useId();
  const current = options.find(o => o.code === value);
  const matches = useMemo(() => {
    const term = fold(deferred.trim());
    if (!term) {
      // Nothing typed: the current choice comes first so it is visible without scrolling or searching.
      const current = options.find(o => o.code === value);
      return current ? [current, ...options.filter(o => o !== current)] : options;
    }
    const found = options.filter(o => fold(o.code).startsWith(term) || fold(o.name).includes(term));
    // Exact code first, then the rest in catalog order.
    return [...found].sort((a, b) => Number(fold(b.code) === term) - Number(fold(a.code) === term));
  }, [options, deferred, value]);

  function choose(option: PickerOption) {
    if (option.disabled) return;
    onChange(option.code);
    setOpen(false);
    setQuery('');
  }

  return <div className="field">
    <span className="field-label" id={listId + '-label'}>{label}</span>
    <button type="button" className="picker-field" aria-haspopup="dialog" aria-labelledby={listId + '-label ' + listId + '-value'}
      aria-describedby={hint ? listId + '-hint' : undefined} disabled={disabled} onClick={() => setOpen(true)}>
      <span id={listId + '-value'}>{value ? <><b>{value}</b>{current && current.name !== value ? <span>{current.name}</span> : null}</> : <span>Not set</span>}</span>
      <Icon as={ChevronDown} size={17}/>
    </button>
    {hint && <span className="field-hint" id={listId + '-hint'}>{hint}</span>}
    <Dialog open={open} onClose={() => { setOpen(false); setQuery(''); }} title={label} size="sm">
      <div className="picker">
        <SearchField label={'Search ' + label.toLowerCase()} value={query} onChange={setQuery} placeholder={placeholder} autoFocus/>
        <p className="visually-hidden" role="status">{matches.length} {matches.length === 1 ? 'result' : 'results'}</p>
        {matches.length === 0 ? <p className="muted-note picker-empty">No matches for “{deferred.trim()}”.</p> :
          <ul className="picker-list" aria-label={label}>{matches.slice(0, VISIBLE_LIMIT).map(option =>
            <li key={option.code}>
              <button type="button" className="picker-option" disabled={option.disabled} aria-current={option.code === value || undefined} onClick={() => choose(option)}>
                <span className="picker-code">{option.code}</span>
                <span className="picker-name">{option.name}{option.note && <small>{option.note}</small>}</span>
                {option.code === value && <Icon as={Check} size={17}/>}
              </button>
            </li>)}</ul>}
        {matches.length > VISIBLE_LIMIT && <p className="fine-print">Showing {VISIBLE_LIMIT} of {matches.length}. Type to narrow the list.</p>}
      </div>
    </Dialog>
  </div>;
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase();
}
