import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import type {components} from '../schema';
import {ApiError, isAbort, isAmount, isInt, isObject, postJson} from './api';
import {isTemplateSpec} from '../features/design/spec';
import {PAYMENT_TERMS, usePreferences, type Preferences} from './preferences';
import {isDraftLogo} from './draftLogo';
import {profileKey} from './profile';

export type Totals = components['schemas']['InvoiceTotals'];
/** Request shapes: the service fills omitted defaults, and the editor keeps absent fields absent. */
export type DraftParty = Partial<components['schemas']['DraftParty']>;
export type DraftPresentation = Partial<components['schemas']['DraftPresentation']>;
/** ISO 4217 code. Any priceable catalog currency with complete storage; PHP, USD or EUR otherwise. */
export type DraftCurrency = string;

export interface DraftLine {
  id: number;
  description: string;
  quantity: string;
  unit: string;
  unit_price: string;
  discount_percent: string;
  /** Fixed discount for the whole line ('' when the line uses a percentage instead). */
  discount_amount: string;
  tax_percent: string;
  /** The unit price already includes tax. */
  tax_inclusive: boolean;
}

/**
 * Snapshot fields this editor shows but does not edit, kept exactly as captured: an old draft keeps
 * the branding it was saved with even after the profile changes. Absent stays absent.
 */
export interface CarriedContent {
  sender?: DraftParty;
  presentation?: DraftPresentation;
  customer?: DraftParty;
  custom_fields?: Record<string, string>;
  /** Terms text as saved, valid while the payment term days are unchanged. */
  terms?: {days: number; text: string};
  /** Sender and branding were fixed by a saved snapshot (even if absent): never refill them from the profile. */
  captured?: true;
}

/** Where this draft lives in the cloud: the revision the next save appends to, and any unconfirmed attempt. */
export interface CloudLink {
  baseId: string | null;
  version: number | null;
  /** Content key of the base revision; equal to the current content means saved. */
  savedKey: string | null;
  /** An attempt without a confirmed response, retried with the same UUID while the request is unchanged. */
  pendingId: string | null;
  pendingKey: string | null;
  /** Opened from an owned legacy record: history before this point is incomplete. */
  legacyId: string | null;
  /** A known later revision of the base. */
  nextId: string | null;
}

export interface Draft {
  currency: DraftCurrency;
  clientName: string;
  issueDate: string;
  termsDays: number;
  notes: string;
  lines: DraftLine[];
  customerEmail: string;
  reference: string;
  draftNumber: string;
  paymentInstructions: string;
  carried: CarriedContent;
  cloud: CloudLink | null;
}

/** Currencies the older partial save path (and offline drafts without the catalog) supports. */
export const CURRENCIES: readonly DraftCurrency[] = ['PHP', 'USD', 'EUR'];
export const isCurrencyCode = (value: unknown): value is DraftCurrency => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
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

export function blankLine(id: number): DraftLine {
  return {id, description: '', quantity: '1', unit: '', unit_price: '0.00', discount_percent: '0', discount_amount: '', tax_percent: '0', tax_inclusive: false};
}

export function blankDraft(currency: DraftCurrency, termsDays: number): Draft {
  return {currency, clientName: '', issueDate: today(), termsDays, notes: '', lines: [blankLine(0)],
    customerEmail: '', reference: '', draftNumber: '', paymentInstructions: '', carried: {}, cloud: null};
}

export function isDraftDirty(draft: Draft, currency: DraftCurrency): boolean {
  const [first] = draft.lines;
  return draft.currency !== currency || draft.clientName !== '' || draft.notes !== '' || draft.lines.length !== 1 ||
    draft.customerEmail !== '' || draft.reference !== '' || draft.draftNumber !== '' || draft.paymentInstructions !== '' ||
    draft.cloud !== null || Object.keys(draft.carried).length > 0 ||
    !first || first.description !== '' || first.quantity !== '1' || first.unit_price !== '0.00' ||
    first.discount_percent !== '0' || first.discount_amount !== '' || first.tax_percent !== '0' || first.tax_inclusive;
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

const uuidOrNull = (v: unknown): string | null => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
const textOrNull = (v: unknown): string | null => typeof v === 'string' ? v : null;

function parseCloud(value: unknown): CloudLink | null {
  if (!isObject(value)) return null;
  const link: CloudLink = {baseId: uuidOrNull(value.baseId), version: isInt(value.version) ? value.version : null,
    savedKey: textOrNull(value.savedKey), pendingId: uuidOrNull(value.pendingId), pendingKey: textOrNull(value.pendingKey),
    legacyId: uuidOrNull(value.legacyId), nextId: uuidOrNull(value.nextId)};
  return link.baseId || link.pendingId || link.legacyId ? link : null;
}

const isPrintable = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);

function parseParty(value: unknown): DraftParty | undefined {
  if (!isObject(value)) return undefined;
  const party: DraftParty = {};
  for (const [key, max] of [['name', 120], ['email', 254], ['phone', 80], ['address', 1000], ['tax_id', 80], ['website', 254]] as const) {
    const field = value[key];
    if (isPrintable(field, max)) party[key] = field;
  }
  return party;
}

/** Captured content from storage or the server, kept only where it has the contract's shape. */
export function parseCarried(value: unknown): CarriedContent {
  if (!isObject(value)) return {};
  const carried: CarriedContent = {};
  const sender = parseParty(value.sender);
  if (sender) carried.sender = sender;
  const customer = parseParty(value.customer);
  if (customer) carried.customer = customer;
  if (isObject(value.presentation)) {
    const p = value.presentation;
    const presentation: DraftPresentation = {};
    if (isPrintable(p.sender_label, 120)) presentation.sender_label = p.sender_label;
    if (isPrintable(p.tagline, 200)) presentation.tagline = p.tagline;
    if (typeof p.logo_png === 'string' && isDraftLogo(p.logo_png)) presentation.logo_png = p.logo_png;
    if (isTemplateSpec(p.design)) presentation.design = p.design;
    carried.presentation = presentation;
  }
  if (isObject(value.custom_fields)) {
    const entries = Object.entries(value.custom_fields).filter((e): e is [string, string] => e[0].length > 0 && e[0].length <= 64 && isPrintable(e[1], 1000)).slice(0, 16);
    carried.custom_fields = Object.fromEntries(entries);
  }
  if (isObject(value.terms) && isInt(value.terms.days) && isPrintable(value.terms.text, 1000)) carried.terms = {days: value.terms.days, text: value.terms.text};
  if (value.captured === true) carried.captured = true;
  return carried;
}

export function parseDraft(value: unknown): Draft | null {
  if (!isObject(value) || !Array.isArray(value.lines) || !isCurrencyCode(value.currency)) return null;
  const lines = value.lines.slice(0, MAX_LINES).flatMap((line, index): DraftLine[] => {
    if (!isObject(line)) return [];
    const text = (key: string, fallback: string) => typeof line[key] === 'string' ? (line[key] as string).slice(0, 200) : fallback;
    return [{id: index, description: text('description', ''), quantity: text('quantity', '1'), unit: text('unit', ''),
      unit_price: text('unit_price', '0.00'), discount_percent: text('discount_percent', '0'), discount_amount: text('discount_amount', ''),
      tax_percent: text('tax_percent', '0'), tax_inclusive: line.tax_inclusive === true}];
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
    customerEmail: typeof value.customerEmail === 'string' ? value.customerEmail.slice(0, 254) : '',
    reference: typeof value.reference === 'string' ? value.reference.slice(0, 80) : '',
    draftNumber: typeof value.draftNumber === 'string' ? value.draftNumber.slice(0, 80) : '',
    paymentInstructions: typeof value.paymentInstructions === 'string' ? value.paymentInstructions.slice(0, 1000) : '',
    carried: parseCarried(value.carried),
    cloud: parseCloud(value.cloud),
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
  /** Records cloud progress without touching the content (the draft stays as the user left it). */
  linkCloud: (patch: Partial<CloudLink>, carried?: CarriedContent) => void;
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
  const linkCloud = useCallback((patch: Partial<CloudLink>, carried?: CarriedContent) => setDraft(old => ({
    ...old, carried: carried ?? old.carried,
    cloud: {baseId: null, version: null, savedKey: null, pendingId: null, pendingKey: null, legacyId: null, nextId: null, ...old.cloud, ...patch},
  })), []);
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
    draft, dirty: isDraftDirty(draft, prefs.homeCurrency), saveState, update, updateLine, addLine, removeLine, replace, linkCloud, reset,
    clearDeviceDraft, draftSender, saveDraftSender, draftLogo, saveDraftLogo,
  }), [draft, prefs.homeCurrency, saveState, update, updateLine, addLine, removeLine, replace, linkCloud, reset, clearDeviceDraft, draftSender, saveDraftSender, draftLogo, saveDraftLogo]);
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

/** Server totals in any currency precision (0–4 digits). `count` checks one total per line. */
export function isTotals(value: unknown, currency: string, count?: number): value is Totals {
  return isObject(value) && value.kind === 'provisional' && value.currency === currency &&
    ['subtotal', 'discount_total', 'tax_total', 'total', 'taxable_total'].every(key => isAmount(value[key])) &&
    Array.isArray(value.lines) && (count === undefined || value.lines.length === count) &&
    value.lines.every(line => isObject(line) && isAmount(line.net) && isAmount(line.tax) && isAmount(line.total));
}

const isZero = (value: string) => /^0*(\.0*)?$/.test(value.trim());

/** The pricing inputs exactly as typed. A fixed discount replaces the percentage (the service rejects both). */
export function draftPayload(draft: Draft) {
  return {
    currency: draft.currency,
    items: draft.lines.map((line, index) => {
      const fixed = line.discount_amount.trim();
      const useFixed = fixed !== '' && !isZero(fixed);
      return {
        description: line.description.trim() || 'Item ' + (index + 1),
        quantity: line.quantity.trim(), unit: line.unit.trim(), unit_price: line.unit_price.trim(),
        discount_percent: useFixed ? '0' : line.discount_percent.trim() || '0', tax_percent: line.tax_percent.trim() || '0',
        ...(useFixed ? {discount_amount: fixed} : {}),
        ...(line.tax_inclusive ? {tax_inclusive: true} : {}),
      };
    }),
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
