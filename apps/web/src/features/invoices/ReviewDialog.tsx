import {useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Check, CloudUpload, Printer, Share2} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {ApiError} from '../../lib/api';
import {commitCompleteDraft, deleteCompleteDraft, draftFailure, loadLatestDraft, planCompleteDraft} from '../../lib/cloudDrafts';
import {exceedsSavedPriceLimit, useDraft, type Draft, type TotalsState} from '../../lib/draft';
import {useSubscription} from '../../lib/entitlement';
import {isLegacyCurrency} from '../../lib/markets';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {privateStorageConfigured, saveDraft} from '../account/privateWorkspace';
import {keepDesignFor} from '../clients/profile/clientProfile';
import {DesignedPaper} from '../design/DesignedPaper';
import {useDocumentPrint} from '../share/ShareDialog';
import {useShareAccess} from '../share/shareAccess';
import {DraftPdfDownload} from './DraftPdfDownload';
import {draftPaperLines} from './draftText';
import {RevisionChoice} from './RevisionChoice';
import './review.css';

export function ReviewDialog({open, onClose, draft, totals, user, sellerName, sellerLogo, branded, due, onShare, fields, completeEnabled, legacyEnabled, privacyEnabled}: {
  open: boolean; onClose: () => void; draft: Draft; totals: TotalsState; user: User | null; sellerName: string;
  sellerLogo: string | null; branded: boolean; due: string; onShare: () => void;
  fields: SnapshotFields; completeEnabled: boolean; legacyEnabled: boolean; privacyEnabled: boolean;
}) {
  const {remember, replace, forgetCurrentDraft, assertDraftCurrent} = useDraft();
  const printDocument = useDocumentPrint(draft);
  const paid = useSubscription();
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [revisionNotice, setRevisionNotice] = useState('');
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (revisionNotice) notice.current?.focus(); }, [revisionNotice]);
  const [comparison, setComparison] = useState<{owner: string; original: Draft; latest: Draft} | null>(null);
  const [saved, setSaved] = useState(false);
  const toast = useToast();
  const id = useRef(crypto.randomUUID());
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), [user?.id]);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const aboveLimit = exceedsSavedPriceLimit(draft);
  const legacySave = legacyEnabled && !draft.cloud && !draft.pendingSave && isLegacyCurrency(draft.currency);
  const inclusive = draft.lines.some(line => line.tax_inclusive);
  const designFor = completeEnabled && !fields.presentation?.catalog_template ? draft.clientName.trim() : '';
  const cancelConfirmation = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirmDelete) cancelConfirmation.current?.focus(); }, [confirmDelete]);
  const close = () => { setStatus(''); setRevisionNotice(''); setConfirmDelete(false); setComparison(null); setConflict(false); setSaved(false); print.clearMessage(); onClose(); };
  const print = useShareAccess({open, version: draft, assertDocument: assertDraftCurrent, onStale: () => close()});

  function chooseRevision(source: 'local' | 'latest') {
    if (!comparison || comparison.owner !== user?.id || comparison.original !== draft || !comparison.latest.cloud) return;
    const {latest} = comparison;
    if (source === 'local') {
      // A rejected request belongs to the old predecessor. Only an explicit new save
      // may create a successor to the revision the person just reviewed.
      const {pendingSave: _pending, ...edits} = draft;
      const stored = remember({...edits, cloud: comparison.latest.cloud});
      setRevisionNotice(stored ? 'Edits restored on this device. Review them before saving a new revision.'
        : 'Edits restored in this tab only. Device storage is unavailable.');
    } else {
      replace(latest);
      setRevisionNotice('Latest saved revision opened. Review it before making changes.');
    }
    setStatus('');
    setComparison(null);
    setConflict(false);
  }

  /** Saving also makes this design the client's default (owner direction). The draft is safe either way. */
  async function keepForClient(owner: string, signal: AbortSignal): Promise<string> {
    if (!designFor) return '';
    const {design = null, background = null} = fields.presentation ?? {};
    try {
      const {name} = await keepDesignFor(owner, {client_name: designFor, client_email: fields.customer?.email ?? '', design: {design, background}}, signal);
      return `New invoices for ${name} start with this design.`;
    } catch {
      return `The design could not be set as the default for ${designFor}.`;
    }
  }

  async function run(action: 'save' | 'delete' | 'reload') {
    if (!user || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    setSaved(false);
    setRevisionNotice('');
    setStatus(action === 'delete' ? 'Deleting…' : action === 'reload' ? 'Opening latest revision…' : 'Saving…');
    let working = draft;
    try {
      if (action === 'delete' && draft.cloud) {
        await deleteCompleteDraft(user.id, draft.cloud.id, controller.signal);
        if (controller.signal.aborted) return;
        const removed = forgetCurrentDraft();
        close();
        toast(removed ? 'Cloud draft deleted' : 'Cloud draft deleted. This browser could not erase the device copy.', removed ? 'success' : 'error');
      } else if (action === 'reload' && draft.cloud) {
        const latest = await loadLatestDraft(user.id, draft.cloud.id, controller.signal);
        if (!latest?.cloud) throw new ApiError('Draft unavailable.', 404);
        if (controller.signal.aborted) return;
        setComparison({owner: user.id, original: draft, latest});
      } else if (action === 'save' && completeEnabled) {
        working = {...draft, draftOrigin: draft.draftOrigin ?? crypto.randomUUID(), snapshot: fields};
        if (working.pendingSave) {
          if (!remember(working)) throw new ApiError('Device storage is unavailable. A cloud save cannot safely be retried.', 507);
          working = await commitCompleteDraft(user.id, working, working.pendingSave, controller.signal);
          if (controller.signal.aborted) return;
          remember(working);
        }
        const pendingSave = await planCompleteDraft(user.id, working, fields);
        if (controller.signal.aborted) return;
        if (pendingSave) {
          working = {...working, pendingSave};
          if (!remember(working)) throw new ApiError('Device storage is unavailable. A cloud save cannot safely be retried.', 507);
          working = await commitCompleteDraft(user.id, working, pendingSave, controller.signal);
          if (controller.signal.aborted) return;
          remember(working);
        }
        setSaved(true);
        setStatus('Draft saved to your workspace. ' + await keepForClient(user.id, controller.signal));
      } else if (action === 'save' && legacySave) {
        await saveDraft(user.id, id.current, draft, controller.signal);
        if (controller.signal.aborted) return;
        setStatus('Draft saved to your workspace');
        id.current = crypto.randomUUID();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (action === 'save' && error instanceof ApiError && [413, 422].includes(error.status) && working.pendingSave) {
        const {pendingSave: _pending, ...editable} = working;
        remember(editable);
      }
      if (action !== 'reload') setConflict(error instanceof ApiError && error.status === 409 && Boolean(working.cloud));
      setConfirmDelete(false);
      setStatus(error instanceof ApiError && error.status === 507 ? error.message
        : completeEnabled ? draftFailure(error) : 'Save failed. Try again.');
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  if (comparison && comparison.owner === user?.id && comparison.original === draft) {
    return <Dialog open={open} onClose={close} title="Review draft" size="lg">
      <RevisionChoice latest={comparison.latest} choose={chooseRevision}/>
    </Dialog>;
  }
  const canSave = Boolean(user && privateStorageConfigured && (completeEnabled || legacySave));
  const note = !paid ? 'Draft only. Numbered invoice issuance is unavailable.'
    : user && legacySave ? 'This workspace saves only currency, quantities and prices. Your other details stay on this device.'
    : user && !completeEnabled ? 'Complete cloud storage is unavailable. Keep working on this device or export a draft backup in Settings.'
    : canSave && designFor && !saved ? `Saving also makes this design the default for ${designFor}.`
    : 'Draft estimate. Numbered invoice issuance is unavailable.';
  const result = print.message || (revisionNotice ? '' : status);
  // Everything fits one screen: the page takes the room that is left, and only a long page scrolls inside its frame.
  return <Dialog open={open} onClose={close} title="Review draft" busy={saving} size="lg">
    <div className="review">
      {revisionNotice && <p tabIndex={-1} ref={notice} role="status" className="field-hint">{revisionNotice}</p>}
      <div className="review-paper" role="group" aria-label="Estimate preview" tabIndex={0}>
        <DesignedPaper source={draft} fields={fields} branded={branded} number="DRAFT" status="" seller={sellerName} logo={sellerLogo} client={draft.clientName} currency={draft.currency} issueDate={draft.issueDate}
          dueDate={due} lines={draftPaperLines(draft, totals)} subtotal={ready?.subtotal ?? null} discount={ready?.discount_total ?? null}
          beforeTax={inclusive ? ready?.taxable_total ?? null : null} tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
      </div>
      {aboveLimit && <p role="status" className="field-hint">Cloud saves and draft PDFs require unit prices below 10,000,000. Your estimate still shows the full amount.</p>}
      {confirmDelete ? <div className="review-confirm">
        <p>Delete this draft and its earlier revisions? This also cancels their schedules. Separate copies stay available.</p>
        <div className="button-row stretch">
          <button type="button" ref={cancelConfirmation} className="button secondary" disabled={saving} onClick={() => setConfirmDelete(false)}>Keep current draft</button>
          <button type="button" className="button danger" disabled={saving} onClick={() => void run('delete')}>Confirm deletion</button>
        </div>
      </div> : <div className="review-actions">
        {!paid && user && ready && <DraftPdfDownload primary owner={user.id} draft={draft} fields={fields}/>}
        {canSave && <button type="button" className="button secondary" aria-label={saved ? 'Saved to workspace' : 'Save private draft'}
          disabled={saving || saved || !ready || aboveLimit || conflict} onClick={() => void run('save')}>
          <Icon as={saved ? Check : CloudUpload} size={18}/>{saved ? 'Saved' : 'Save'}</button>}
        {paid && <button type="button" className="button secondary review-print" aria-label="Print estimate" title="Print" disabled={saving || !ready} aria-disabled={print.checking}
          onClick={() => void print.printWith(() => printDocument(draft.snapshot?.draft_number?.trim() || 'draft-estimate', close))}><Icon as={Printer} size={19}/></button>}
        {paid && <button type="button" className="button primary" aria-label="Share estimate" disabled={saving || !ready} onClick={onShare}><Icon as={Share2} size={18}/>Share</button>}
      </div>}
      {conflict && <button type="button" className="button secondary block" disabled={saving} onClick={() => void run('reload')}>Review latest revision</button>}
      <div role="status" className="review-status" data-saved={saved || undefined}>{result}</div>
      {!result && !confirmDelete && <p className="fine-print">{note}</p>}
      {user && draft.cloud && privacyEnabled && !conflict && !confirmDelete && <button type="button" className="link-button danger review-delete"
        disabled={saving} onClick={() => setConfirmDelete(true)}>Delete cloud draft</button>}
    </div>
  </Dialog>;
}
