import {useCallback, useEffect, useRef, useState} from 'react';
import {useToast} from '../../components/ui/Toast';
import {ApiError} from '../../lib/api';
import {commitCompleteDraft, deleteCompleteDraft, draftFailure, loadLatestDraft, planCompleteDraft} from '../../lib/cloudDrafts';
import {useDraft, type Draft} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {saveDraft} from '../account/privateWorkspace';
import {keepDesignFor} from '../clients/profile/clientProfile';
import {isNumberUsed, readNextNumber} from './nextNumber';
import {isHigher, nextFree} from './numberRule';

/** `complete` keeps the whole invoice, `prices` only its currency, quantities and prices. */
export type SaveKind = 'complete' | 'prices' | null;
/** `number`: another invoice has this number already. `conflict`: the invoice was saved somewhere else meanwhile. `stopped`: the person went on to something else. */
export type SaveResult = {at: 'saved'; draft: Draft} | {at: 'number' | 'conflict' | 'failed' | 'stopped'};
/** What the last action said, and about which draft: an edit makes the words out of date. */
interface Said { about: Draft; text: string; saved: boolean }
/** `left`: the person went on to something else. A save goes on then, because the account may have the invoice already. */
interface Operation { controller: AbortController; saves: boolean; left: boolean }
const start = (saves = false): Operation => ({controller: new AbortController(), saves, left: false});
interface Comparison { owner: string; original: Draft; latest: Draft }

const NO_STORAGE = 'Device storage is unavailable. A cloud save cannot safely be retried.';

/** Saving the reviewed draft to the account, and the two ways out when another copy was saved in the meantime. */
export function useDraftSaving({owner, draft, fields, kind, designFor, onNumberUsed, onDeleted}: {
  owner: string | null; draft: Draft; fields: SnapshotFields; kind: SaveKind;
  /** The client whose new invoices will start with this design, or nothing. */
  designFor: string; onNumberUsed: (number: string) => void; onDeleted: () => void;
}) {
  const {remember, saving, setSaving, follow, replace, forgetCurrentDraft, lastNumber, takeNumber, assertDeviceSession} = useDraft();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState<Said | null>(null);
  const [conflict, setConflict] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [restored, setRestored] = useState('');
  const pricesId = useRef(crypto.randomUUID());
  const operation = useRef<Operation | null>(null);
  const leave = useCallback(() => {
    const running = operation.current;
    operation.current = null;
    if (running?.saves) running.left = true;
    else running?.controller.abort();
  }, []);
  useEffect(() => leave, [owner, leave]);

  /** One action at a time. */
  async function run<T>(words: string, action: (signal: AbortSignal, owner: string) => Promise<T>, failed: (error: unknown) => void, running = start()): Promise<T | null> {
    if (!owner || operation.current || saving) return null;
    const {controller} = running;
    operation.current = running;
    setBusy(words);
    if (running.saves) setSaving(true);
    setSaid(null);
    setRestored('');
    try {
      return await action(controller.signal, owner);
    } catch (error) {
      if (!controller.signal.aborted) failed(error);
      return null;
    } finally {
      if (running.saves) setSaving(false);
      if (operation.current === running) {
        operation.current = null;
        setBusy('');
      }
    }
  }
  const explain = (error: unknown) => error instanceof ApiError && error.status === 507 ? error.message
    : kind === 'prices' ? 'Save failed. Try again.' : draftFailure(error);

  /** Saving also makes this design the client's default (owner direction). The draft is safe either way. */
  async function keepForClient(id: string, signal: AbortSignal): Promise<string> {
    if (!designFor) return '';
    const {design = null, background = null} = fields.presentation ?? {};
    try {
      const {name} = await keepDesignFor(id, {client_name: designFor, client_email: fields.customer?.email ?? '', design: {design, background}}, signal);
      return `Invoice saved. New invoices for ${name} start with this design.`;
    } catch {
      return `Invoice saved. New invoices for ${designFor} keep their earlier design.`;
    }
  }

  /** Someone who left the review hears it wherever they are now, but not after they logged out. */
  function tell(text: string, tone: 'success' | 'error') {
    try { assertDeviceSession(); } catch { return; }
    toast(text, tone);
  }

  async function save(): Promise<SaveResult> {
    const running = start(kind === 'complete');
    // `working` is what goes to the account, `shown` is what is open on this device. They differ once the person types on.
    let working = draft, shown = draft, gone = false;
    let problem: 'number' | 'conflict' | 'failed' | 'stopped' = 'failed';
    const keep = (next: Draft, settled = false) => {
      const now = follow(shown, next, settled);
      working = next;
      // Another invoice is open by now, so there is nothing to keep of this one on the device.
      gone = now === null;
      if (now) shown = now.open;
      return now?.kept ?? true;
    };
    const saved = await run('Saving…', async (signal, id) => {
      signal.addEventListener('abort', () => { problem = 'stopped'; });
      if (kind === 'prices') {
        await saveDraft(id, pricesId.current, draft, signal);
        signal.throwIfAborted();
        pricesId.current = crypto.randomUUID();
        setSaid({about: draft, text: 'Invoice saved.', saved: true});
        return draft;
      }
      const commit = async (pending: NonNullable<Draft['pendingSave']>) => {
        // The request is kept on this device first, so the same save can be repeated after an unknown result.
        if (!keep({...working, pendingSave: pending})) throw new ApiError(NO_STORAGE, 507);
        keep(await commitCompleteDraft(id, working, pending, signal), true);
      };
      // From here on the invoice is known by this, also when it is changed while it is being saved.
      keep({...draft, draftOrigin: draft.draftOrigin ?? crypto.randomUUID()});
      // A new invoice never stays without a number. An older one gets a number only when the person adds it.
      const page = draft.cloud || draft.pendingSave || fields.draft_number?.trim() ? fields : {...fields, draft_number: nextFree(await readNextNumber(id, signal), lastNumber)};
      working = {...working, snapshot: page};
      if (working.pendingSave) await commit(working.pendingSave);
      const pending = await planCompleteDraft(id, working, page);
      if (pending) await commit(pending);
      else keep(working, true);
      // An older invoice that is saved again doesn't set the count back.
      const number = page.draft_number ?? '';
      if (!draft.cloud || isHigher(number, lastNumber)) takeNumber(number);
      const text = await keepForClient(id, signal);
      setSaid({about: shown, text: text || 'Invoice saved.', saved: true});
      if (running.left) tell(text || 'Invoice saved', 'success');
      return working;
    }, error => {
      const used = isNumberUsed(error);
      // The service refused these words for good, so the same request must not be repeated.
      if (error instanceof ApiError && (used || [413, 422].includes(error.status)) && working.pendingSave) {
        const {pendingSave: _pending, ...editable} = working;
        keep(editable);
      }
      const changed = !used && error instanceof ApiError && error.status === 409 && Boolean(working.cloud);
      problem = used ? 'number' : changed ? 'conflict' : 'failed';
      setConflict(changed);
      const text = used ? 'Choose another invoice number, then save again.' : explain(error);
      setSaid({about: shown, text, saved: false});
      if (running.left) tell(gone ? `The invoice for ${working.clientName || 'your client'} wasn’t saved.` : text, 'error');
      if (used && !gone) onNumberUsed(working.snapshot?.draft_number?.trim() ?? '');
    }, running);
    // What was to follow the save, like sending or printing, isn't wanted anymore.
    if (running.left) return {at: 'stopped'};
    return saved ? {at: 'saved', draft: saved} : {at: problem};
  }

  const remove = () => run('Deleting…', async (signal, id) => {
    if (!draft.cloud) return;
    await deleteCompleteDraft(id, draft.cloud.id, signal);
    signal.throwIfAborted();
    const removed = forgetCurrentDraft();
    onDeleted();
    toast(removed ? 'Invoice deleted' : 'Invoice deleted. This browser could not erase the copy on this device.', removed ? 'success' : 'error');
  }, error => {
    setConflict(error instanceof ApiError && error.status === 409);
    setSaid({about: draft, text: draftFailure(error), saved: false});
  });

  const openLatest = () => run('Opening the latest version…', async (signal, id) => {
    const latest = draft.cloud ? await loadLatestDraft(id, draft.cloud.id, signal) : null;
    if (!latest?.cloud) throw new ApiError('This invoice isn’t available.', 404);
    signal.throwIfAborted();
    setComparison({owner: id, original: draft, latest});
  }, error => setSaid({about: draft, text: draftFailure(error), saved: false}));

  const current = comparison && comparison.owner === owner && comparison.original === draft ? comparison.latest : null;
  function choose(source: 'local' | 'latest') {
    if (!current?.cloud) return;
    if (source === 'local') {
      // A rejected request belongs to the old predecessor. Only an explicit new save
      // may create a successor to the revision the person just reviewed.
      const {pendingSave: _pending, ...edits} = draft;
      setRestored(remember({...edits, cloud: current.cloud}) ? 'Edits restored on this device. Review them before saving a new revision.'
        : 'Edits restored in this tab only. Device storage is unavailable.');
    } else {
      replace(current);
      setRestored('Latest saved revision opened. Review it before making changes.');
    }
    setSaid(null);
    setComparison(null);
    setConflict(false);
  }

  const heard = said?.about === draft ? said : null;
  const now = busy || (saving ? 'Saving…' : '');
  return {busy: now, message: now || (heard?.text ?? ''), saved: heard?.saved === true, conflict, latest: current, restored,
    save, remove, openLatest, choose, closeLatest: () => setComparison(null),
    /** Before the invoice changes on this page. */
    stop: () => { leave(); setBusy(''); }};
}
