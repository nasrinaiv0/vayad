import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import type {components} from '../schema';
import {ApiError, isAbort, isObject, postJson} from './api';
import {PAYMENT_TERMS, usePreferences, type HomeCurrency, type Preferences} from './preferences';
import {isDraftLogo} from './draftLogo';
import {profileKey} from './profile';

export type Totals = components['schemas']['InvoiceTotals'];
export type DraftCurrency = HomeCurrency;

export interface DraftLine {
  id: number;
  description: string;
  quantity: string;
  unit: string;
  unit_price: string;
  discount_percent: string;
  tax_percent: string;
}

export interface Draft {
  currency: DraftCurrency;
  clientName: string;
  issueDate: string;
  termsDays: number;
  notes: string;
  lines: DraftLine[];
}

export const CURRENCIES: readonly DraftCurrency[] = ['PHP', 'USD', 'EUR'];
const MAX_LINES = 50;

function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const value = new Date(iso + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function blankLine(id: number): DraftLine {
  return {id, description: '', quantity: '1', unit: '', unit_price: '0.00', discount_percent: '0', tax_percent: '0'};
}

export function blankDraft(currency: DraftCurrency, termsDays: number): Draft {
  return {currency, clientName: '', issueDate: today(), termsDays, notes: '', lines: [blankLine(0)]};
}

export function isDraftDirty(draft: Draft, currency: DraftCurrency): boolean {
  const [first] = draft.lines;
  return draft.currency !== currency || draft.clientName !== '' || draft.notes !== '' || draft.lines.length !== 1 ||
    !first || first.description !== '' || first.quantity !== '1' || first.unit_price !== '0.00' ||
    first.discount_percent !== '0' || first.tax_percent !== '0';
}

/* ---- Local persistence (this device only, per account) -------------------------------------- */

const storageKey = (owner: string) => 'vayad.draft.' + owner;
const senderKey = (owner: string) => 'vayad.draft-sender.' + owner;
const logoKey = (owner: string) => 'vayad.draft-logo.' + owner;
const cleanSender = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);

function restore(owner: string): Draft | null {
  try {
    const raw = localStorage.getItem(storageKey(owner));
    return raw ? parseDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function parseDraft(value: unknown): Draft | null {
  if (!isObject(value) || !Array.isArray(value.lines) || !CURRENCIES.includes(value.currency as DraftCurrency)) return null;
  const lines = value.lines.slice(0, MAX_LINES).flatMap((line, index): DraftLine[] => {
    if (!isObject(line)) return [];
    const text = (key: string, fallback: string) => typeof line[key] === 'string' ? (line[key] as string).slice(0, 200) : fallback;
    return [{id: index, description: text('description', ''), quantity: text('quantity', '1'), unit: text('unit', ''),
      unit_price: text('unit_price', '0.00'), discount_percent: text('discount_percent', '0'), tax_percent: text('tax_percent', '0')}];
  });
  if (!lines.length) return null;
  const date = typeof value.issueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.issueDate)
    ? new Date(value.issueDate + 'T00:00:00Z') : null;
  return {
    currency: value.currency as DraftCurrency,
    clientName: typeof value.clientName === 'string' ? value.clientName.slice(0, 120) : '',
    issueDate: date && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value.issueDate ? value.issueDate as string : today(),
    termsDays: typeof value.termsDays === 'number' && [0, ...PAYMENT_TERMS].includes(value.termsDays) ? value.termsDays : 30,
    notes: typeof value.notes === 'string' ? value.notes.slice(0, 1000) : '',
    lines,
  };
}

/** Payment terms as printed and shown: 0 days is due on receipt. */
export const termsLabel = (days: number) => days === 0 ? 'Due on receipt' : 'Net ' + days + ' days';

/** Device keys that belong to this account: preferences plus its own draft, never another
 * account's draft left on a shared browser. */
export function deviceKeysFor(owner: string): string[] {
  try {
    return ['vayad.appearance', 'vayad.preferences', storageKey(owner), senderKey(owner), logoKey(owner), profileKey(owner)].filter(key => localStorage.getItem(key) !== null);
  } catch {
    return [];
  }
}

/** Removes one account's draft, e.g. on sign-out on a shared device. */
export function clearDraft(owner: string): void {
  try {
    localStorage.removeItem(storageKey(owner));
    localStorage.removeItem(senderKey(owner));
    localStorage.removeItem(logoKey(owner));
  } catch { /* storage unavailable */ }
}

/* ---- Context ---------------------------------------------------------------------------------- */

type SaveState = 'idle' | 'saving' | 'saved' | 'unavailable';
type DraftDefaults = Pick<Preferences, 'homeCurrency' | 'paymentTermsDays'>;

interface DraftContextValue {
  draft: Draft;
  dirty: boolean;
  saveState: SaveState;
  update: (patch: Partial<Omit<Draft, 'lines'>>) => void;
  updateLine: (id: number, patch: Partial<Omit<DraftLine, 'id'>>) => void;
  addLine: () => number;
  removeLine: (id: number) => void;
  replace: (next: Draft) => void;
  reset: () => void;
  clearDeviceDraft: (defaults: DraftDefaults) => boolean;
  draftSender: string;
  saveDraftSender: (value: string) => boolean;
  draftLogo: string;
  saveDraftLogo: (value: string) => boolean;
}

const DraftContext = createContext<DraftContextValue | null>(null);

export function DraftProvider({owner, children}: {owner: string; children: ReactNode}) {
  const [prefs] = usePreferences();
  const [draft, setDraft] = useState<Draft>(() => restore(owner) ?? blankDraft(prefs.homeCurrency, prefs.paymentTermsDays));
  const [draftSender, setDraftSender] = useState(() => {
    try { return cleanSender(localStorage.getItem(senderKey(owner)) ?? ''); } catch { return ''; }
  });
  const [draftLogo, setDraftLogo] = useState(() => {
    try {
      const stored = localStorage.getItem(logoKey(owner)) ?? '';
      return isDraftLogo(stored) ? stored : '';
    } catch { return ''; }
  });
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const nextId = useRef(draft.lines.reduce((max, line) => Math.max(max, line.id), 0) + 1);
  const first = useRef(true);
  const timer = useRef<number>(0);
  const cleared = useRef<Draft | null>(null);

  // Persisting to device storage is a side effect on an external system, debounced.
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    if (draft === cleared.current) return undefined;
    setSaveState('saving');
    timer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(storageKey(owner), JSON.stringify(draft));
        setSaveState('saved');
      } catch {
        setSaveState('unavailable');
      }
    }, 400);
    return () => window.clearTimeout(timer.current);
  }, [draft, owner]);

  const update = useCallback((patch: Partial<Omit<Draft, 'lines'>>) => setDraft(old => ({...old, ...patch})), []);
  const updateLine = useCallback((id: number, patch: Partial<Omit<DraftLine, 'id'>>) =>
    setDraft(old => ({...old, lines: old.lines.map(line => line.id === id ? {...line, ...patch} : line)})), []);
  const addLine = useCallback((): number => {
    const id = nextId.current++;
    setDraft(old => old.lines.length >= MAX_LINES ? old : {...old, lines: [...old.lines, blankLine(id)]});
    return id;
  }, []);
  const removeLine = useCallback((id: number) => setDraft(old => old.lines.length <= 1 ? old : {...old, lines: old.lines.filter(line => line.id !== id)}), []);
  const replace = useCallback((next: Draft) => setDraft({...next, lines: next.lines.map(line => ({...line, id: nextId.current++}))}), []);
  const reset = useCallback(() => setDraft({...blankDraft(prefs.homeCurrency, prefs.paymentTermsDays), lines: [blankLine(nextId.current++)]}), [prefs.homeCurrency, prefs.paymentTermsDays]);
  const saveDraftSender = useCallback((value: string) => {
    const sender = cleanSender(value);
    try {
      if (sender) localStorage.setItem(senderKey(owner), sender);
      else localStorage.removeItem(senderKey(owner));
      setDraftSender(sender);
      return true;
    } catch { return false; }
  }, [owner]);
  const clearDeviceDraft = useCallback(({homeCurrency, paymentTermsDays}: DraftDefaults) => {
    window.clearTimeout(timer.current);
    const next = blankDraft(homeCurrency, paymentTermsDays);
    cleared.current = next;
    setDraft(next);
    try {
      localStorage.removeItem(storageKey(owner));
      localStorage.removeItem(senderKey(owner));
      localStorage.removeItem(logoKey(owner));
      setDraftSender('');
      setDraftLogo('');
      setSaveState('idle');
      return true;
    } catch {
      setSaveState('unavailable');
      return false;
    }
  }, [owner]);
  const saveDraftLogo = useCallback((value: string) => {
    if (value && !isDraftLogo(value)) return false;
    try {
      if (value) localStorage.setItem(logoKey(owner), value);
      else localStorage.removeItem(logoKey(owner));
      setDraftLogo(value);
      return true;
    } catch { return false; }
  }, [owner]);

  const value = useMemo<DraftContextValue>(() => ({
    draft, dirty: isDraftDirty(draft, prefs.homeCurrency), saveState, update, updateLine, addLine, removeLine, replace, reset,
    clearDeviceDraft, draftSender, saveDraftSender, draftLogo, saveDraftLogo,
  }), [draft, prefs.homeCurrency, saveState, update, updateLine, addLine, removeLine, replace, reset, clearDeviceDraft, draftSender, saveDraftSender, draftLogo, saveDraftLogo]);
  return <DraftContext.Provider value={value}>{children}</DraftContext.Provider>;
}

export function useDraft(): DraftContextValue {
  const value = useContext(DraftContext);
  if (!value) throw new Error('useDraft must be used inside DraftProvider');
  return value;
}

/* ---- Server-authoritative totals ------------------------------------------------------------- */

export type TotalsState =
  | {status: 'loading'}
  | {status: 'invalid'; message: string}
  | {status: 'error'; message: string}
  | {status: 'ready'; totals: Totals};

function isTotals(value: unknown, currency: string, count: number): value is Totals {
  const money = (v: unknown) => typeof v === 'string' && /^-?\d{1,16}(\.\d{1,2})?$/.test(v);
  return isObject(value) && value.kind === 'provisional' && value.currency === currency &&
    ['subtotal', 'discount_total', 'tax_total', 'total', 'taxable_total'].every(key => money(value[key])) &&
    Array.isArray(value.lines) && value.lines.length === count &&
    value.lines.every(line => isObject(line) && money(line.net) && money(line.tax) && money(line.total));
}

export function draftPayload(draft: Draft) {
  return {
    currency: draft.currency,
    items: draft.lines.map((line, index) => ({
      description: line.description.trim() || 'Item ' + (index + 1),
      quantity: line.quantity.trim(), unit: line.unit.trim(), unit_price: line.unit_price.trim(),
      discount_percent: line.discount_percent.trim() || '0', tax_percent: line.tax_percent.trim() || '0',
    })),
  };
}

/** Totals are always computed by the Python API; the browser never does financial math. */
export function useDraftTotals(draft: Draft): {state: TotalsState; retry: () => void} {
  const [state, setState] = useState<TotalsState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const payload = useMemo(() => JSON.stringify(draftPayload(draft)), [draft]);

  useEffect(() => {
    const controller = new AbortController();
    setState({status: 'loading'});
    const body: unknown = JSON.parse(payload);
    const count = draft.lines.length;
    const timer = window.setTimeout(() => {
      postJson('/api/v1/draft/invoice-totals', body, (v): v is Totals => isTotals(v, draft.currency, count), controller.signal)
        .then(totals => setState({status: 'ready', totals}))
        .catch((error: unknown) => {
          if (isAbort(error) || controller.signal.aborted) return;
          if (error instanceof ApiError && error.status === 422) {
            setState({status: 'invalid', message: error.message === 'Invalid draft input' ? 'Check quantities, prices and percentages.' : error.message});
          } else {
            setState({status: 'error', message: error instanceof Error ? error.message : 'Totals unavailable'});
          }
        });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
    // `payload` captures every input that affects totals.
  }, [payload, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  return {state, retry: useCallback(() => setAttempt(n => n + 1), [])};
}
