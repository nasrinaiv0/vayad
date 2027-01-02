import {useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Check, CloudUpload, Copy, Download, Ellipsis, FileDown, LayoutTemplate, Pencil, Printer, Send, Trash} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {MenuButton, type MenuItem} from '../../components/ui/MenuButton';
import {BarAction} from '../../components/ui/PageBar';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {useDraft} from '../../lib/draft';
import {useSubscription} from '../../lib/entitlement';
import {formatDate, formatDecimal} from '../../lib/format';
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
import {missingFrom, StillMissing, type Missing} from './StillMissing';
import type {SendNumber} from './useDraftEmail';
import {useDraftPdf, type PdfPage} from './useDraftPdf';
import {useDraftSaving, type SaveKind} from './useDraftSaving';
import './review.css';

/** Waits until a number that was just added is on the page. */
const painted = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** The invoice as the client gets it, and the one next step. Everything else waits in the menu. */
export function ReviewPage({user, named, number, onName, onEdit, onFix, onDesign, onNumberUsed, onKeepNumber, ...page}: DraftPageProps & {
  user: User | null; number: SendNumber;
  /** Whether the invoice says who it is from. Nothing goes out before it does. */
  named: boolean; onName: () => void; onEdit: () => void; onFix: (what: Missing) => void; onDesign: () => void;
  onNumberUsed: (number: string) => void;
  /** Gives this invoice its number for good where no account counts, and answers with the fields that go out. */
  onKeepNumber: () => SnapshotFields;
}) {
  const {draft, fields, totals} = page;
  const {dirty, remember, takeNumber, assertDraftCurrent} = useDraft();
  const {assertCurrent} = useDeviceRecords();
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  const toast = useToast();
  const printDocument = useDocumentPrint(draft);
  const [open, setOpen] = useState<'send' | 'delete' | null>(null);

  const ready = totals.status === 'ready';
  const missing = missingFrom(draft);
  const sendable = ready && !missing.includes('item');
  const complete = paid && capabilities?.complete_drafts_configured === true;
  const pricesOnly = paid && capabilities !== null && !complete && !draft.cloud && !draft.pendingSave && isLegacyCurrency(draft.currency);
  const kind: SaveKind = !user || !privateStorageConfigured ? null : complete ? 'complete' : pricesOnly ? 'prices' : null;
  const designFor = complete && !draft.designOf && !fields.presentation?.catalog_template ? draft.clientName.trim() : '';

  const saving = useDraftSaving({owner: user?.id ?? null, draft, fields, kind, designFor, onNumberUsed, onDeleted: onEdit});
  const pdf = useDraftPdf({owner: user?.id ?? null, draft, fields, mayShare: paid});
  const access = useShareAccess({open: true, version: draft, assertDocument: assertDraftCurrent, onStale: () => setOpen(null)});
  const hasPdf = user !== null && !draft.legacy && canMakePdf(fields);
  const assertDocument = () => { assertCurrent(); assertDraftCurrent(); };

  /** Copying replaces the invoice on this device, so the original is saved first. */
  async function duplicate() {
    const saved = await saving.save();
    if (saved.at !== 'saved') return;
    remember(copyOf(saved.draft, fields));
    onEdit();
    toast('This is a copy. The original is in your invoices.');
  }
  /** The number of an invoice that goes out is taken, so it is saved first. Answers with the page to hand over, or null to stop. */
  async function keepFirst(): Promise<PdfPage | null> {
    if (kind !== 'complete') return {draft, fields: onKeepNumber()};
    if (draft.cloud && !dirty) return {draft, fields};
    const result = await saving.save();
    if (result.at === 'saved') return {draft: result.draft, fields: result.draft.snapshot ?? fields};
    // A used number or a newer version needs the person, and someone who went on to something else no longer wants it. Any other failure is said on the page and doesn't hold the invoice back.
    if (result.at !== 'failed') return null;
    if (!draft.cloud) takeNumber(fields.draft_number ?? '');
    return {draft, fields};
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
    ...(paid && hasPdf && sendable ? [{label: 'Save or share the PDF', icon: FileDown, act: download}] : []),
    // The Android app has no print window. There the PDF is the way to paper.
    ...(paid && sendable && !inApp() ? [{label: 'Print', icon: Printer, act: print}] : []),
    {label: 'Edit', icon: Pencil, act: onEdit},
    ...(kind === 'complete' && ready && !saving.conflict ? [{label: 'Duplicate', icon: Copy, act: () => void duplicate()}] : []),
    {label: 'Change design', icon: LayoutTemplate, act: () => { saving.stop(); onDesign(); }},
    ...(user && draft.cloud && paid && capabilities?.draft_privacy_configured === true && !saving.conflict
      ? [{label: 'Delete invoice', icon: Trash, danger: true, act: () => setOpen('delete')}] : []),
  ];
  const note = !paid ? (hasPdf ? 'Your invoice stays on this device. Download the PDF to keep a copy.'
    : 'PDF download is unavailable here. Your invoice stays on this device until you log out.')
    : kind === 'prices' ? 'This workspace saves only currency, quantities and prices. Your other details stay on this device.'
    : user && !complete ? 'Vayad can’t save invoices to your account right now. Yours stays on this device, and Settings can make a backup.'
    : kind && designFor && !saving.saved ? `Saving also makes this design the default for ${designFor}.`
    : '';

  return <section className="editor review-page" aria-label="Review" tabIndex={-1}>
    <BarAction><MenuButton label="More for this invoice" icon={Ellipsis} items={items} className="review-menu"/></BarAction>
    <PageHeader title="Review" subtitle="This is the page your client gets."/>
    {saving.restored && <Restored text={saving.restored}/>}
    {draft.legacy && <p className="card panel-card">This older invoice has only its currency, quantities and prices. Fill in what is missing, then save it.</p>}
    <StillMissing missing={missing} onFix={what => { saving.stop(); onFix(what); }}/>
    <h2 className="visually-hidden">Invoice page</h2>
    <div className="editor-grid">
      <div className="editor-preview"><DraftPage {...page}/></div>
      <div className="review-controls">
        <div className="editor-bar review-bar">
          {ready && (paid || hasPdf) && <div className="review-amount" aria-hidden="true">
            <span>Total due</span>
            <strong>{formatDecimal(draft.currency, totals.totals.total)}</strong>
            {page.due && <span className="review-date">Due {formatDate(page.due)}</span>}
          </div>}
          <p role="status" className="review-status" data-saved={saving.saved || undefined}>{saving.busy || access.message || saving.message}</p>
          {saving.conflict ? <button type="button" className="button secondary" disabled={saving.busy !== ''} onClick={() => void saving.openLatest()}>See the latest version</button>
            : kind && <button type="button" className={'button secondary' + (saving.saved ? ' is-idle' : '')} disabled={saving.busy !== '' || !ready} aria-disabled={saving.saved} onClick={() => { if (!saving.saved) void saving.save(); }}>
              <Icon as={saving.saved ? Check : CloudUpload} size={18}/>{saving.saved ? 'Saved' : 'Save'}</button>}
          {paid ? <button type="button" className="button primary" disabled={!sendable || saving.busy !== ''} aria-disabled={access.checking} onClick={send}><Icon as={Send} size={18}/>Send</button>
            : hasPdf && <button type="button" className="button primary" disabled={!sendable} onClick={download}><Icon as={Download} size={18}/>Download PDF</button>}
        </div>
        {note && <p className="fine-print">{note}</p>}
      </div>
    </div>

    {pdf.state.at !== 'idle' && <PdfSheet state={pdf.state} assertDocument={assertDocument} onMake={() => void pdf.make()} onSave={file => void pdf.save(file)} onClose={pdf.cancel}/>}
    {open === 'send' && paid && <SendSheet draft={draft} fields={fields} number={number} assertDocument={assertDocument} onClose={() => setOpen(null)} onSent={() => { setOpen(null); number.next(); }}/>}
    {open === 'delete' && <DeleteDraft onClose={() => setOpen(null)} onDelete={() => { setOpen(null); void saving.remove(); }}/>}
    {saving.latest && <Dialog open size="lg" title="Latest version" onClose={saving.closeLatest}><RevisionChoice latest={saving.latest} choose={saving.choose}/></Dialog>}
  </section>;
}

function Restored({text}: {text: string}) {
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => { notice.current?.focus(); }, [text]);
  return <p ref={notice} tabIndex={-1} role="status" className="card panel-card">{text}</p>;
}

function DeleteDraft({onClose, onDelete}: {onClose: () => void; onDelete: () => void}) {
  return <Dialog open size="sm" title="Delete this invoice?" onClose={onClose}
    description="This deletes the invoice and its earlier versions, and cancels its schedules. Copies you made stay."
    footer={<div className="button-row stretch"><button type="button" className="button secondary" data-autofocus onClick={onClose}>Keep invoice</button>
      <button type="button" className="button danger" onClick={onDelete}>Delete invoice</button></div>}><></></Dialog>;
}
