import {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import type {components} from '../schema';
import {ApiError, isAbort, isObject} from './api';
import {localToday} from './format';
import {beforeLock, unsavedKey, useDeviceRecords, versionKey} from './deviceRecords';
import {usePlanRequest} from './planRequest';
import {PAYMENT_TERMS, usePreferences, type HomeCurrency, type Preferences} from './preferences';
import {isDraftLogo} from './draftLogo';
import {profileKey} from './profile';
import {chatsKey} from './chatStore';
import {mapKey} from './reminderMap';
import {seenKey} from './seenNotices';
import {wrongAmount} from './lineAmounts';
import {currencyDigits, isDraftCurrency, LEGACY_DRAFT_CURRENCIES} from './markets';
import {isDocumentTitle, isSnapshotFields, snapshotFields, type SnapshotFields} from './snapshotFields';
import {isCatalogTemplate, type CatalogTemplate} from './catalogTemplate';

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
  discount_amount?: string;
  tax_inclusive?: boolean;
}

export interface Draft {
  currency: DraftCurrency;
  clientName: string;
  issueDate: string;
  termsDays: number;
  notes: string;
  lines: DraftLine[];
  catalogTemplate?: CatalogTemplate;
  snapshot?: SnapshotFields;
  cloud?: {id: string; savedContent: string};
  pendingSave?: PendingDraftSave;
  draftOrigin?: string;
  legacy?: true;
  printedTerms?: string;
  /** The saved client whose own design still has to be read. Until then, saving leaves that design alone. */
  designOf?: string | undefined;
}

export interface PendingDraftSave {
  id: string;
  request: unknown;
}

export const CURRENCIES = LEGACY_DRAFT_CURRENCIES;
const MAX_LINES = 50;

/** A day that isn't one comes back unchanged, because a page has to survive it. */
export function addDays(iso: string, days: number): string {
  const value = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(value.getTime())) return iso;
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** True when the draft holds only the untouched starter line, which an import should replace. */
export function isBlankDraftLine(lines: readonly DraftLine[]): boolean {
  const [only] = lines;
  return lines.length === 1 && !!only && !only.description && only.quantity === '1' && !only.unit &&
    /^0(\.0+)?$/.test(only.unit_price) && only.discount_percent === '0' && only.tax_percent === '0' && !only.discount_amount && !only.tax_inclusive;
}

/** Room left for imported lines, counting a lone blank starter line as free. */
export function importRoom(lines: readonly DraftLine[]): number {
  return MAX_LINES - (isBlankDraftLine(lines) ? 0 : lines.length);
}

function blankLine(id: number, currency: DraftCurrency): DraftLine {
  const digits = currencyDigits(currency) ?? 2;
  const unit_price = digits ? '0.' + '0'.repeat(digits) : '0';
  return {id, description: '', quantity: '1', unit: '', unit_price, discount_percent: '0', tax_percent: '0'};
}

export function blankDraft(currency: DraftCurrency, termsDays: number): Draft {
  return {currency, clientName: '', issueDate: localToday(), termsDays, notes: '', lines: [blankLine(0, currency)]};
}

function isDraftDirty(draft: Draft, currency: DraftCurrency, termsDays: number): boolean {
  const [first] = draft.lines;
  return Boolean(draft.catalogTemplate || draft.snapshot || draft.cloud || draft.pendingSave || draft.legacy) || draft.currency !== currency || draft.clientName !== '' || draft.notes !== '' ||
    draft.issueDate !== localToday() || draft.termsDays !== termsDays || draft.lines.length !== 1 ||
    !first || first.description !== '' || first.quantity !== '1' || !/^0(?:\.0+)?$/.test(first.unit_price) || first.unit !== '' || Boolean(first.discount_amount || first.tax_inclusive) ||
    first.discount_percent !== '0' || first.tax_percent !== '0';
}

/** An invoice that was edited while it was being saved: the words of `typed`, with the number and the place in the account of `saved`. */
function withSaveOf({cloud: _cloud, pendingSave: _pending, legacy: _legacy, ...typed}: Draft, saved: Draft): Draft {
  const snapshot = typed.snapshot ? {...typed.snapshot, draft_number: typed.snapshot.draft_number || saved.snapshot?.draft_number || null} : saved.snapshot;
  return {...typed, ...(snapshot && {snapshot}), ...(saved.cloud && {cloud: saved.cloud}), ...(saved.pendingSave && {pendingSave: saved.pendingSave}),
    ...(saved.legacy && {legacy: saved.legacy})};
}

/* ---- Local persistence (this device only, per account) -------------------------------------- */

export const demoDraftOwner = (owner: string) => 'demo.' + owner;
const storageKey = (owner: string) => 'vayad.draft.' + owner;
export const contactsKey = (owner:string) => 'vayad.contacts.' + owner;
const senderKey = (owner: string) => 'vayad.draft-sender.' + owner;
const logoKey = (owner: string) => 'vayad.draft-logo.' + owner;
const lastNumberKey = (owner: string) => 'vayad.last-number.' + owner;
const titleKey = (owner: string) => 'vayad.invoice-title.' + owner;
/** What writing invoices leaves on this device for one account. Its business details have their own key. */
const ownKeys = (owner: string) => [storageKey(owner), contactsKey(owner), senderKey(owner), logoKey(owner), lastNumberKey(owner), titleKey(owner), chatsKey(owner), seenKey(owner), mapKey(owner), unsavedKey(owner)];
const limitCharacters = (text: string, maximum: number) => [...text].slice(0, maximum).join('');
const cleanLine = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);

/** `settled` marks a saved invoice without a single edit since. There is nothing to continue in it. */
const contentOf = (draft: Draft, settled: boolean) => JSON.stringify(settled ? {...draft, settled} : draft);
function restore(owner: string): {draft: Draft; settled: boolean} | null {
  try {
    const raw = localStorage.getItem(storageKey(owner));
    const value: unknown = raw ? JSON.parse(raw) : null;
    const draft = parseDraft(value);
    return draft && {draft, settled: Boolean(draft.cloud) && isObject(value) && value.settled === true};
  } catch {
    return null;
  }
}

// Browser maxlength and prefix slicing can turn a pasted amount into a different,
// valid price. Keep the whole entry or an explicitly invalid, bounded marker.
export function draftNumber(value: string): string {
  if (value.length <= 200) return value;
  const trimmed = value.trim();
  return trimmed.length <= 200 ? trimmed : '…';
}

export function parseDraft(value: unknown): Draft | null {
  if (!isObject(value) || !Array.isArray(value.lines) || !isDraftCurrency(value.currency)) return null;
  const lines = value.lines.slice(0, MAX_LINES).flatMap((line, index): DraftLine[] => {
    if (!isObject(line)) return [];
    const text = (key: string, fallback: string) => typeof line[key] === 'string' ? limitCharacters(line[key] as string, 200) : fallback;
    const number = (key: string, fallback: string) => typeof line[key] === 'string' ? draftNumber(line[key] as string) : fallback;
    return [{id: index, description: text('description', ''), quantity: number('quantity', '1'), unit: text('unit', ''),
      unit_price: number('unit_price', '0.00'), discount_percent: number('discount_percent', '0'), tax_percent: number('tax_percent', '0'),
      ...(typeof line.discount_amount === 'string' ? {discount_amount: number('discount_amount', '')} : {}),
      ...(line.tax_inclusive === true ? {tax_inclusive: true} : {})}];
  });
  if (!lines.length) return null;
  const date = typeof value.issueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.issueDate)
    ? new Date(value.issueDate + 'T00:00:00Z') : null;
  return {
    currency: value.currency as DraftCurrency,
    clientName: typeof value.clientName === 'string' ? limitCharacters(value.clientName, 120) : '',
    issueDate: date && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value.issueDate ? value.issueDate as string : localToday(),
    termsDays: typeof value.termsDays === 'number' && [0, ...PAYMENT_TERMS].includes(value.termsDays) ? value.termsDays : 30,
    notes: typeof value.notes === 'string' ? limitCharacters(value.notes, 1000) : '',
    lines,
    ...(isCatalogTemplate(value.catalogTemplate) ? {catalogTemplate: value.catalogTemplate} : {}),
    ...(isSnapshotFields(value.snapshot) ? {snapshot: snapshotFields(value.snapshot)} : {}),
    ...(value.legacy === true ? {legacy: true} : {}),
    ...(typeof value.printedTerms === 'string' ? {printedTerms: limitCharacters(value.printedTerms, 1000)} : {}),
    ...(typeof value.designOf === 'string' && /^[\da-f-]{36}$/i.test(value.designOf) ? {designOf: value.designOf} : {}),
    ...(typeof value.draftOrigin === 'string' && /^[\da-f-]{36}$/i.test(value.draftOrigin) ? {draftOrigin: value.draftOrigin} : {}),
    ...(isObject(value.pendingSave) && typeof value.pendingSave.id === 'string' &&
      /^[\da-f-]{36}$/i.test(value.pendingSave.id) && isObject(value.pendingSave.request)
      ? {pendingSave: {id: value.pendingSave.id, request: value.pendingSave.request}} : {}),
    ...(isObject(value.cloud) && typeof value.cloud.id === 'string' && /^[\da-f-]{36}$/i.test(value.cloud.id) &&
      typeof value.cloud.savedContent === 'string' && /^[\da-f]{64}$/.test(value.cloud.savedContent)
      ? {cloud: {id: value.cloud.id, savedContent: value.cloud.savedContent}} : {}),
  };
}

/** Payment terms as printed and shown: 0 days is due on receipt. */
export const termsLabel = (days: number) => days === 0 ? 'Due on receipt' : 'Net ' + days + ' days';

/**
 * Snapshot only this workspace and shared display preferences. Propagate read failures so the
 * export never presents an inaccessible store as an empty backup.
 */
export function deviceRecordsFor(owner: string, openDraft?: Draft): Record<string, string> {
  const records: Record<string, string> = {};
  for (const key of ['vayad.appearance', 'vayad.preferences', profileKey(owner), ...ownKeys(owner)]) {
    const value = localStorage.getItem(key);
    if (value !== null) records[key] = value;
  }
  if (openDraft) records[storageKey(owner)] = JSON.stringify(openDraft);
  return records;
}

/** Removes one account's draft, e.g. on sign-out on a shared device. */
export function clearDraft(owner: string): void {
  try {
    localStorage.removeItem(versionKey(owner));
    for (const key of [owner, demoDraftOwner(owner)].flatMap(ownKeys)) localStorage.removeItem(key);
  } catch { /* storage unavailable */ }
}

/* ---- Context ---------------------------------------------------------------------------------- */

/** Another tab wrote this account's draft after this tab last read or saved it. */
export class DraftReplacedError extends Error {}

type SaveState = 'idle' | 'saving' | 'saved' | 'unavailable';
type DraftDefaults = Pick<Preferences, 'homeCurrency' | 'paymentTermsDays'>;

interface DraftContextValue {
  /** Whose working records these are on this device. */
  owner: string;
  draft: Draft;
  /** Something would be lost with this invoice. False for a blank one, and for a saved one that wasn't changed. */
  dirty: boolean;
  saveState: SaveState;
  assertDeviceSession: () => void;
  /** Throws when the stored draft is no longer the one this tab read or saved. */
  assertDraftCurrent: () => void;
  update: (patch: Partial<Omit<Draft, 'lines'>>) => void;
  updateLine: (id: number, patch: Partial<Omit<DraftLine, 'id'>>) => void;
  addLine: () => number;
  /** Adds imported lines, replacing a single untouched blank line, up to the line limit. */
  importLines: (lines: ReadonlyArray<Omit<DraftLine, 'id'>>) => void;
  removeLine: (id: number) => void;
  /** Puts a removed line back where it was. */
  restoreLine: (line: DraftLine, index: number) => void;
  replace: (next: Draft) => void;
  remember: (next: Draft) => boolean;
  /** A save is on its way, also after the person left the review. The next one waits for it. */
  saving: boolean;
  setSaving: (on: boolean) => void;
  /**
   * Puts what a save made of `from` in its place. What was typed meanwhile stays, as changes to the same invoice.
   * Answers with what is open then and whether this device could keep it, or null when another invoice is open by now.
   * `settled` says that the account has exactly this.
   */
  follow: (from: Draft, next: Draft, settled: boolean) => {open: Draft; kept: boolean} | null;
  forgetCurrentDraft: () => boolean;
  reset: () => void;
  clearDeviceDraft: (defaults: DraftDefaults) => boolean;
  /** This tab and another one both changed the invoice. Nothing is stored until the person picks one. */
  changedElsewhere: boolean;
  pickCopy: (which: 'this' | 'other' | 'later') => void;
  draftSender: string;
  saveDraftSender: (value: string) => boolean;
  draftLogo: string;
  saveDraftLogo: (value: string) => boolean;
  /** The number of the last invoice that left this device. Without an account the next one counts on from here. */
  lastNumber: string;
  takeNumber: (value: string) => void;
  /** The title a new invoice starts with, or nothing for the usual one. */
  invoiceTitle: string;
  saveInvoiceTitle: (value: string) => void;
}

const DraftContext = createContext<DraftContextValue | null>(null);

export function DraftProvider({owner, children}: {owner: string; children: ReactNode}) {
  const [prefs] = usePreferences();
  const {assertCurrent:assertDeviceSession, invalidate} = useDeviceRecords();
  const [opened] = useState(() => restore(owner));
  const [draft, setDraft] = useState<Draft>(() => opened?.draft ?? blankDraft(prefs.homeCurrency, prefs.paymentTermsDays));
  // Every edit makes a new object, so the invoice that was opened or saved is recognised by itself.
  const [settled, setSettled] = useState(opened?.settled ? opened.draft : null);
  const [readAtOpen] = useState(() => {
    try { return localStorage.getItem(storageKey(owner)); } catch { return null; }
  });
  const stored = useRef(readAtOpen);
  const [draftSender, setDraftSender] = useState(() => {
    try { return cleanLine(localStorage.getItem(senderKey(owner)) ?? ''); } catch { return ''; }
  });
  const [draftLogo, setDraftLogo] = useState(() => {
    try {
      const stored = localStorage.getItem(logoKey(owner)) ?? '';
      return isDraftLogo(stored) ? stored : '';
    } catch { return ''; }
  });
  const [lastNumber, setLastNumber] = useState(() => {
    try { return cleanLine(localStorage.getItem(lastNumberKey(owner)) ?? ''); } catch { return ''; }
  });
  const [invoiceTitle, setInvoiceTitle] = useState(() => {
    try {
      const title = localStorage.getItem(titleKey(owner));
      return isDocumentTitle(title) ? title : '';
    } catch { return ''; }
  });
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saving, setSaving] = useState(false);
  const nextId = useRef(draft.lines.reduce((max, line) => Math.max(max, line.id), 0) + 1);
  const initial = useRef(draft);
  const timer = useRef<number>(0);
  const cleared = useRef<Draft | null>(null);

  // Persisting to device storage is a side effect on an external system, debounced. A write that
  // is still waiting is finished, never dropped, when the page hides or the provider unmounts, so
  // an edit made just before a reload, tab close or workspace switch is kept.
  const pending = useRef<{owner: string; content: string} | null>(null);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const write = pending.current;
    if (!write) return;
    try {
      assertDeviceSession();
      if (localStorage.getItem(storageKey(write.owner)) !== stored.current) {
        setChangedElsewhere(true);
        return;
      }
      localStorage.setItem(storageKey(write.owner), write.content);
      pending.current = null;
      stored.current = write.content;
      setSaveState('saved');
    } catch {
      setSaveState('unavailable');
    }
  }, [assertDeviceSession]);
  useEffect(() => {
    if (draft === initial.current || draft === cleared.current) return undefined;
    pending.current = {owner, content: contentOf(draft, draft === settled)};
    setSaveState('saving');
    timer.current = window.setTimeout(flush, 400);
    return () => window.clearTimeout(timer.current);
  }, [draft, settled, owner, flush]);
  useEffect(() => beforeLock(flush), [flush]);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, [flush]);

  /** Shows what another tab stored. Every tab writes one and the same invoice, so an old copy must not stay open. */
  const adopt = useCallback(() => {
    const other = restore(owner);
    const next = other ? {...other.draft, lines: other.draft.lines.map(line => ({...line, id: nextId.current++}))} : blankDraft(prefs.homeCurrency, prefs.paymentTermsDays);
    window.clearTimeout(timer.current);
    pending.current = null;
    cleared.current = next;
    setDraft(next);
    setSettled(other?.settled ? next : null);
    setSaveState(other ? 'saved' : 'idle');
  }, [owner, prefs.homeCurrency, prefs.paymentTermsDays]);
  /** False when nothing changed, or when the device can't say. */
  const readStored = useCallback(() => {
    try {
      const content = localStorage.getItem(storageKey(owner));
      if (content === stored.current) return false;
      stored.current = content;
      return true;
    } catch { return false; }
  }, [owner]);
  useEffect(() => {
    const catchUp = () => {
      if (pending.current) flush();
      else if (readStored()) adopt();
    };
    const changed = (event: StorageEvent) => { if (event.key === storageKey(owner)) catchUp(); };
    const shown = () => { if (document.visibilityState === 'visible') catchUp(); };
    window.addEventListener('storage', changed);
    // A page that was put away hears nothing meanwhile.
    window.addEventListener('pageshow', catchUp);
    document.addEventListener('visibilitychange', shown);
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener('pageshow', catchUp);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [owner, flush, readStored, adopt]);
  const pickCopy = useCallback((which: 'this' | 'other' | 'later') => {
    setChangedElsewhere(false);
    if (which === 'later') return;
    readStored();
    if (which === 'other') adopt();
    else flush();
  }, [readStored, adopt, flush]);

  const assertDraftCurrent = useCallback(() => {
    if (localStorage.getItem(storageKey(owner)) !== stored.current) throw new DraftReplacedError('Draft replaced');
  }, [owner]);
  const update = useCallback((patch: Partial<Omit<Draft, 'lines'>>) => setDraft(old => ({...old, ...patch})), []);
  const updateLine = useCallback((id: number, patch: Partial<Omit<DraftLine, 'id'>>) =>
    setDraft(old => ({...old, lines: old.lines.map(line => line.id === id ? {...line, ...patch} : line)})), []);
  const addLine = useCallback((): number => {
    const id = nextId.current++;
    setDraft(old => old.lines.length >= MAX_LINES ? old : {...old, lines: [...old.lines, blankLine(id, old.currency)]});
    return id;
  }, []);
  const importLines = useCallback((incoming: ReadonlyArray<Omit<DraftLine, 'id'>>) => setDraft(old => {
    const kept = isBlankDraftLine(old.lines) ? [] : old.lines;
    const fresh = incoming.slice(0, MAX_LINES - kept.length).map(line => ({...line, id: nextId.current++}));
    return fresh.length ? {...old, lines: [...kept, ...fresh]} : old;
  }), []);
  const removeLine = useCallback((id: number) => setDraft(old => old.lines.length <= 1 ? old : {...old, lines: old.lines.filter(line => line.id !== id)}), []);
  const restoreLine = useCallback((line: DraftLine, index: number) => setDraft(old => old.lines.length >= MAX_LINES || old.lines.some(({id}) => id === line.id)
    ? old : {...old, lines: [...old.lines.slice(0, index), line, ...old.lines.slice(index)]}), []);
  const replace = useCallback((next: Draft) => {
    // The same invoice can be opened again while it is being saved. That save must not take the older words for a change.
    const made = {...next, ...(saving && {draftOrigin: crypto.randomUUID()}), lines: next.lines.map(line => ({...line, id: nextId.current++}))};
    setDraft(made);
    setSettled(next.cloud && !next.pendingSave ? made : null);
  }, [saving]);
  const reset = useCallback(() => setDraft({...blankDraft(prefs.homeCurrency, prefs.paymentTermsDays), lines: [blankLine(nextId.current++, prefs.homeCurrency)]}), [prefs.homeCurrency, prefs.paymentTermsDays]);
  // A save answers after the page may have changed, so it has to see the invoice that is open then.
  const open = useRef(draft);
  useLayoutEffect(() => { open.current = draft; }, [draft]);
  const keep = useCallback((next: Draft, asSaved: boolean) => {
    window.clearTimeout(timer.current);
    pending.current = null;
    open.current = next;
    setDraft(next);
    setSettled(asSaved ? next : null);
    try {
      assertDeviceSession();
      const content = contentOf(next, asSaved);
      localStorage.setItem(storageKey(owner), content);
      stored.current = content;
      cleared.current = next;
      setSaveState('saved');
      return true;
    } catch {
      setSaveState('unavailable');
      return false;
    }
  }, [assertDeviceSession, owner]);
  const remember = useCallback((next: Draft) => keep(next, false), [keep]);
  const follow = useCallback((from: Draft, next: Draft, asSaved: boolean) => {
    const now = open.current;
    if (now === from) return {open: next, kept: keep(next, asSaved)};
    if (!now.draftOrigin || now.draftOrigin !== from.draftOrigin) return null;
    if (now.cloud?.id === next.cloud?.id && now.pendingSave?.id === next.pendingSave?.id) return {open: now, kept: true};
    const typed = withSaveOf(now, next);
    return {open: typed, kept: keep(typed, false)};
  }, [keep]);
  const forgetCurrentDraft = useCallback(() => {
    window.clearTimeout(timer.current);
    pending.current = null;
    const next = blankDraft(prefs.homeCurrency, prefs.paymentTermsDays);
    cleared.current = next;
    setDraft(next);
    try {
      assertDeviceSession();
      localStorage.removeItem(storageKey(owner));
      stored.current = null;
      setSaveState('idle');
      return true;
    } catch {
      setSaveState('unavailable');
      return false;
    }
  }, [assertDeviceSession, owner, prefs.homeCurrency, prefs.paymentTermsDays]);
  const saveDraftSender = useCallback((value: string) => {
    const sender = cleanLine(value);
    try {
      assertDeviceSession();
      if (sender) localStorage.setItem(senderKey(owner), sender);
      else localStorage.removeItem(senderKey(owner));
      setDraftSender(sender);
      return true;
    } catch { return false; }
  }, [assertDeviceSession, owner]);
  const clearDeviceDraft = useCallback(({homeCurrency, paymentTermsDays}: DraftDefaults) => {
    try {
      invalidate();
      for (const key of ownKeys(owner)) localStorage.removeItem(key);
      stored.current = null;
      // A failed write must leave the open draft and pending edits intact.
      window.clearTimeout(timer.current);
      pending.current = null;
      const next = blankDraft(homeCurrency, paymentTermsDays);
      cleared.current = next;
      setDraft(next);
      setDraftSender('');
      setDraftLogo('');
      setLastNumber('');
      setInvoiceTitle('');
      setSaveState('idle');
      return true;
    } catch {
      setSaveState('unavailable');
      return false;
    }
  }, [invalidate, owner]);
  const saveDraftLogo = useCallback((value: string) => {
    if (value && !isDraftLogo(value)) return false;
    try {
      assertDeviceSession();
      if (value) localStorage.setItem(logoKey(owner), value);
      else localStorage.removeItem(logoKey(owner));
      setDraftLogo(value);
      return true;
    } catch { return false; }
  }, [assertDeviceSession, owner]);
  const takeNumber = useCallback((value: string) => {
    const number = cleanLine(value);
    // Without a digit there is nothing to count on from.
    if (!/[0-9]/.test(number)) return;
    setLastNumber(number);
    try {
      assertDeviceSession();
      localStorage.setItem(lastNumberKey(owner), number);
    } catch { /* The count goes on in this tab. */ }
  }, [assertDeviceSession, owner]);
  const saveInvoiceTitle = useCallback((value: string) => {
    const title = isDocumentTitle(value) ? value : '';
    setInvoiceTitle(title);
    try {
      assertDeviceSession();
      if (title) localStorage.setItem(titleKey(owner), title);
      else localStorage.removeItem(titleKey(owner));
    } catch { /* The choice stays in this tab. */ }
  }, [assertDeviceSession, owner]);

  const value = useMemo<DraftContextValue>(() => ({
    owner, draft, dirty: draft !== settled && isDraftDirty(draft, prefs.homeCurrency, prefs.paymentTermsDays), saveState, update, updateLine, addLine, importLines, removeLine, restoreLine, replace, remember, saving, setSaving, follow, forgetCurrentDraft, reset,
    assertDeviceSession, assertDraftCurrent, clearDeviceDraft, changedElsewhere, pickCopy, draftSender, saveDraftSender, draftLogo, saveDraftLogo, lastNumber, takeNumber, invoiceTitle, saveInvoiceTitle,
  }), [owner, draft, settled, prefs.homeCurrency, prefs.paymentTermsDays, saveState, update, updateLine, addLine, importLines, removeLine, restoreLine, replace, remember, saving, follow, forgetCurrentDraft, reset, assertDeviceSession, assertDraftCurrent, clearDeviceDraft, changedElsewhere, pickCopy, draftSender, saveDraftSender, draftLogo, saveDraftLogo, lastNumber, takeNumber, invoiceTitle, saveInvoiceTitle]);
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

/** Validate the API's internal accounting identities before display, review or
 * restore. The server alone prices items, applies rates and rounds each line. */
export function isTotals(value: unknown, currency: string, inclusive: readonly boolean[]): value is Totals {
  const digits = currencyDigits(currency);
  if (digits === null || !isObject(value) || value.kind !== 'provisional' || value.currency !== currency ||
      !Array.isArray(value.lines) || value.lines.length !== inclusive.length || !inclusive.length || inclusive.length > 100) return false;
  // At most 100 items of up to six quantity and nine unit-price digits. An
  // aggregate before discounts can be larger than Number.MAX_SAFE_INTEGER.
  const money = (field: unknown) => {
    if (typeof field !== 'string' || field.length > 22 || !/^(0|[1-9]\d{0,16})(\.\d{1,4})?$/.test(field)) return null;
    const [whole, fraction=''] = field.split('.');
    return fraction.length === digits ? BigInt(whole + fraction) : null;
  };
  let subtotal=0n, discounts=0n, taxable=0n, taxes=0n;
  for (const [index, line] of value.lines.entries()) {
    if (!isObject(line)) return false;
    const gross=money(line.gross), discount=money(line.discount), net=money(line.net);
    const tax=money(line.tax), total=money(line.total);
    if (gross === null || discount === null || net === null || tax === null || total === null ||
        net + tax !== total || gross - discount !== (inclusive[index] ? total : net)) return false;
    subtotal += gross;
    discounts += discount;
    taxable += net;
    taxes += tax;
  }
  return money(value.subtotal) === subtotal && money(value.discount_total) === discounts &&
    money(value.taxable_total) === taxable && money(value.tax_total) === taxes &&
    money(value.total) === taxable + taxes && taxable + taxes <= 999999999999n * 10n ** BigInt(digits);
}

export function priceAtCurrencyPrecision(price: string, currency: DraftCurrency): string {
  const minorUnits = currencyDigits(currency);
  const match = /^(\d+)(?:\.(\d+))$/.exec(price);
  if (minorUnits === null || !match || !match[1] || !match[2]) return price;
  const fraction = match[2].slice(minorUnits);
  if (!fraction || /[1-9]/.test(fraction)) return price;
  return minorUnits ? match[1] + '.' + match[2].slice(0, minorUnits) : match[1];
}

export function draftPayload(draft: Draft) {
  return {
    currency: draft.currency,
    items: draft.lines.map((line, index) => ({
      description: line.description.trim() || 'Item ' + (index + 1),
      quantity: line.quantity.trim(), unit: line.unit.trim(), unit_price: priceAtCurrencyPrecision(line.unit_price.trim(), draft.currency),
      discount_percent: line.discount_percent.trim() || '0', tax_percent: line.tax_percent.trim() || '0',
      tax_inclusive: line.tax_inclusive === true,
      ...(line.discount_amount?.trim() ? {discount_amount: line.discount_amount.trim()} : {}),
    })),
  };
}

/** Authenticated workspaces always require the API, including after failures. */
export function useDraftTotals(draft: Draft): {state: TotalsState; retry: () => void} {
  const request = usePlanRequest();
  const [answer, setAnswer] = useState<{payload:string; state:TotalsState}>();
  const [attempt, setAttempt] = useState(0);
  const input = useMemo(() => draftPayload(draft), [draft]);
  const payload = JSON.stringify(input);
  // The service could read a number another way than the person meant it, so an unclear one never leaves.
  const wrong = wrongAmount(draft.lines, draft.currency);
  useEffect(() => {
    if (wrong) return;
    const controller = new AbortController();
    const setState=(state:TotalsState)=>setAnswer({payload,state});
    setState({status: 'loading'});
    const body: unknown = JSON.parse(payload);
    const inclusive = draft.lines.map(line => line.tax_inclusive === true);
    const timer = window.setTimeout(() => {
      request('/api/v1/draft/invoice-totals', (v): v is Totals => isTotals(v, draft.currency, inclusive), controller.signal, body)
        .then(totals => { if (!controller.signal.aborted) setState({status: 'ready', totals}); })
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
  }, [payload, wrong, attempt, request]); // eslint-disable-line react-hooks/exhaustive-deps

  // An old response cannot authorize review of newly edited values, even for one paint.
  const state = useMemo<TotalsState>(() => wrong ? {status: 'invalid', message: wrong} : answer?.payload === payload ? answer.state : {status: 'loading'}, [wrong, answer, payload]);
  return {state, retry: useCallback(() => setAttempt(n => n + 1), [])};
}
