import {useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Check, CloudUpload, Copy, Download, Ellipsis, FileDown, LayoutTemplate, Pencil, Printer, Send, Trash} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {MenuButton, type MenuItem} from '../../components/ui/MenuButton';
import {BarAction} from '../../components/ui/PageBar';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {exceedsSavedPriceLimit, useDraft} from '../../lib/draft';
import {useSubscription} from '../../lib/entitlement';
import {isLegacyCurrency} from '../../lib/markets';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {useWorkspaceData} from '../../lib/workspace';
import {privateStorageConfigured} from '../account/privateWorkspace';
import {SendSheet} from '../send/SendSheet';
import {useDocumentPrint} from '../share/ShareDialog';
import {useShareAccess} from '../share/shareAccess';
import {copyOf} from './draftText';
import {canMakePdf, documentName, inApp} from './draftPdf';
import {DraftPage, type DraftPageProps} from './EditorPreview';
import {PdfSheet} from './PdfSheet';
import {RevisionChoice} from './RevisionChoice';
import type {SendNumber} from './useDraftEmail';
import {useDraftPdf, type PdfPage} from './useDraftPdf';
import {useDraftSaving, type SaveKind} from './useDraftSaving';
import './review.css';

/** Waits until a number that was just added is on the page. */
const painted = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** The invoice as the client gets it, and the one next step. Everything else waits in the menu. */
export function ReviewPage({user, named, number, onName, onEdit, onDesign, onNumberUsed, onKeepNumber, ...page}: DraftPageProps & {
  user: User | null; number: SendNumber;
  /** Whether the invoice says who it is from. Nothing goes out before it does. */
  named: boolean; onName: () => void; onEdit: () => void; onDesign: () => void;
  onNumberUsed: (number: string) => void;
  /** Gives this invoice its number for good where no account counts, and answers with the fields that go out. */
  onKeepNumber: () => SnapshotFields;
}) {
  const {draft, fields, totals} = page;
  const {dirty, remember, assertDraftCurrent} = useDraft();
  const {assertCurrent} = useDeviceRecords();
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  const toast = useToast();
  const printDocument = useDocumentPrint(draft);
  const [open, setOpen] = useState<'send' | 'delete' | null>(null);

  const ready = totals.status === 'ready';
  const tooLarge = exceedsSavedPriceLimit(draft);
  const complete = paid && capabilities?.complete_drafts_configured === true;
  const pricesOnly = paid && capabilities !== null && !complete && !draft.cloud && !draft.pendingSave && isLegacyCurrency(draft.currency);
  const kind: SaveKind = !user || !privateStorageConfigured ? null : complete ? 'complete' : pricesOnly ? 'prices' : null;
  const designFor = complete && !fields.presentation?.catalog_template ? draft.clientName.trim() : '';

  const saving = useDraftSaving({owner: user?.id ?? null, draft, fields, kind, designFor, onNumberUsed, onDeleted: onEdit});
  const pdf = useDraftPdf({owner: user?.id ?? null, draft, fields, mayShare: paid});
  const access = useShareAccess({open: true, version: draft, assertDocument: assertDraftCurrent, onStale: () => setOpen(null)});
  const hasPdf = user !== null && !draft.legacy && canMakePdf(draft, fields);
  const assertDocument = () => { assertCurrent(); assertDraftCurrent(); };

  /** Copying replaces the draft on this device, so the original is saved first. */
  async function duplicate() {
    const saved = await saving.save();
    if (saved.at !== 'saved') return;
    remember(copyOf(saved.draft, fields));
    onEdit();
    toast('This is a copy. The original is in your invoices.');
  }
  /** The number of an invoice that goes out is taken, so it is saved first. Answers with the page to hand over, or null to stop. */
  async function keepFirst(): Promise<PdfPage | null> {
    if (kind !== 'complete' || tooLarge) return {draft, fields: onKeepNumber()};
    if (draft.cloud && !dirty) return {draft, fields};
    const result = await saving.save();
    if (result.at === 'saved') return {draft: result.draft, fields: result.draft.snapshot ?? fields};
    // A used number or a newer version needs the person. Any other failure is said on the page and doesn't hold the invoice back.
    return result.at === 'failed' ? {draft, fields} : null;
  }
  async function makePdf() {
    const kept = await keepFirst();
    if (kept) await pdf.make(kept);
  }
  const send = () => named ? void access.share(async approved => { await approved; if (await keepFirst()) setOpen('send'); }) : onName();
  const download = () => named ? void makePdf() : onName();
  const print = () => void access.share(async approved => {
    await approved;
    const kept = await keepFirst();
    if (!kept) return;
    await painted();
    printDocument(documentName(kept.fields), access.clearMessage);
  }, '', 'Nothing was printed.');

  const items: MenuItem[] = [
    ...(paid && hasPdf && ready ? [{label: 'Save or share the PDF', icon: FileDown, act: download}] : []),
    // The Android app has no print window. There the PDF is the way to paper.
    ...(paid && ready && !inApp() ? [{label: 'Print', icon: Printer, act: print}] : []),
    {label: 'Edit', icon: Pencil, act: onEdit},
    ...(kind === 'complete' && ready && !tooLarge && !saving.conflict ? [{label: 'Duplicate', icon: Copy, act: () => void duplicate()}] : []),
    {label: 'Change design', icon: LayoutTemplate, act: () => { saving.stop(); onDesign(); }},
    ...(user && draft.cloud && paid && capabilities?.draft_privacy_configured === true && !saving.conflict
      ? [{label: 'Delete saved draft', icon: Trash, danger: true, act: () => setOpen('delete')}] : []),
  ];
  const note = !paid ? 'Draft only. Numbered invoice issuance is unavailable.'
    : kind === 'prices' ? 'This workspace saves only currency, quantities and prices. Your other details stay on this device.'
    : user && !complete ? 'Complete cloud storage is unavailable. Keep working on this device or export a draft backup in Settings.'
    : kind && designFor && !saving.saved ? `Saving also makes this design the default for ${designFor}.`
    : 'Draft estimate. Numbered invoice issuance is unavailable.';

  return <section className="editor review-page" aria-label="Review" tabIndex={-1}>
    <BarAction><MenuButton label="More for this invoice" icon={Ellipsis} items={items} className="review-menu"/></BarAction>
    <PageHeader title="Review" subtitle="This is the page your client gets."/>
    {saving.restored && <Restored text={saving.restored}/>}
    {draft.legacy && <p className="card panel-card">This older record contains only the currency, quantities and prices. Review and complete its missing details before saving a new draft.</p>}
    <h2 className="visually-hidden">Invoice page</h2>
    <div className="editor-grid">
      <div className="editor-preview"><DraftPage {...page}/></div>
    </div>
    {tooLarge && <p className="field-hint review-limit">Cloud saves and draft PDFs require unit prices below 10,000,000. Your estimate still shows the full amount.</p>}
    <div className="editor-bar review-bar">
      <p role="status" className="review-status" data-saved={saving.saved || undefined}>{saving.busy || access.message || saving.message}</p>
      {saving.conflict ? <button type="button" className="button secondary" disabled={saving.busy !== ''} onClick={() => void saving.openLatest()}>Review latest revision</button>
        : kind && <button type="button" className="button secondary" disabled={saving.busy !== '' || saving.saved || !ready || tooLarge} onClick={() => void saving.save()}>
          <Icon as={saving.saved ? Check : CloudUpload} size={18}/>{saving.saved ? 'Saved' : 'Save draft'}</button>}
      {paid ? <button type="button" className="button primary" disabled={!ready || saving.busy !== ''} aria-disabled={access.checking} onClick={send}><Icon as={Send} size={18}/>Send</button>
        : hasPdf && <button type="button" className="button primary" disabled={!ready} onClick={download}><Icon as={Download} size={18}/>Download PDF</button>}
    </div>
    <p className="fine-print">{note}</p>

    {pdf.state.at !== 'idle' && <PdfSheet state={pdf.state} assertDocument={assertDocument} onMake={() => void pdf.make()} onSave={file => void pdf.save(file)} onClose={pdf.cancel}/>}
    {open === 'send' && paid && <SendSheet draft={draft} fields={fields} number={number} assertDocument={assertDocument} onClose={() => setOpen(null)} onSent={() => { setOpen(null); number.next(); }}/>}
    {open === 'delete' && <DeleteDraft onClose={() => setOpen(null)} onDelete={() => { setOpen(null); void saving.remove(); }}/>}
    {saving.latest && <Dialog open size="lg" title="Latest revision" onClose={saving.closeLatest}><RevisionChoice latest={saving.latest} choose={saving.choose}/></Dialog>}
  </section>;
}

function Restored({text}: {text: string}) {
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => { notice.current?.focus(); }, [text]);
  return <p ref={notice} tabIndex={-1} role="status" className="card panel-card">{text}</p>;
}

function DeleteDraft({onClose, onDelete}: {onClose: () => void; onDelete: () => void}) {
  return <Dialog open size="sm" title="Delete this draft?" onClose={onClose}
    description="This deletes the draft and its earlier revisions, and cancels their schedules. Separate copies stay available."
    footer={<div className="button-row stretch"><button type="button" className="button secondary" data-autofocus onClick={onClose}>Keep draft</button>
      <button type="button" className="button danger" onClick={onDelete}>Delete draft</button></div>}><></></Dialog>;
}
