import {lazy, Suspense, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Pencil} from 'lucide-react';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {addDays, exceedsSavedPriceLimit, isBlankDraftLine, priceAtCurrencyPrecision, useDraft, useDraftTotals, type DraftLine} from '../../lib/draft';
import {currencyDigits, isDraftCurrency} from '../../lib/markets';
import {navigate} from '../../lib/router';
import {emptyParty} from '../../lib/snapshotFields';
import {useWorkspaceData} from '../../lib/workspace';
import {InvoiceSchedule} from '../automation/InvoiceSchedule';
import {UndoNote, type Note} from '../automation/UndoNote';
import type {Contact} from '../clients/contacts';
import {ShareDialog} from '../share/ShareDialog';
import {ClientSheet} from './ClientSheet';
import {DatesSheet} from './DatesSheet';
import {DesignSheet} from './DesignSheet';
import {DraftPdfDownload} from './DraftPdfDownload';
import {estimateText} from './draftText';
import {EditorBar, TotalParts} from './EditorBar';
import {EditorOptions, type OptionSheet} from './EditorOptions';
import {EditorPreview} from './EditorPreview';
import {invoiceMark} from './invoiceMark';
import {LineItems} from './LineItems';
import {LineSheet} from './LineSheet';
import {NotesSheet} from './NotesSheet';
import {pageContent} from './pageContent';
import {PaySheet} from './PaySheet';
import {ReviewDialog} from './ReviewDialog';
import {SenderDialog} from './SenderDialog';
import {SenderSheet} from './SenderSheet';
import {useClientDesign} from './useClientDesign';
import type {SendNumber} from './useDraftEmail';
import {useInvoiceFields} from './useInvoiceFields';
import './editor.css';

const EmailDialog = lazy(() => import('./EmailDialog').then(m => ({default: m.EmailDialog})));
const MOST_LINES = 50;
type Sheet = 'client' | OptionSheet;
type Step = 'name' | 'review' | 'share' | 'email';
interface Removed { line: DraftLine; index: number }

/** The invoice being written, in the order people think of it: who, what, when, how it looks and how to pay. */
export function InvoiceEditor({user, clientNames, sellerName, personalBranding, onRecurring}: {
  user: User | null; clientNames: readonly string[]; sellerName: string; personalBranding: boolean; onRecurring: (id: string) => void;
}) {
  const {draft, update, addLine, removeLine, restoreLine, remember, saveState, saveDraftSender, assertDraftCurrent} = useDraft();
  const {capabilities} = useWorkspaceData();
  const {fields, kept, edit, template, locked, premium, paid, profile, logo} = useInvoiceFields({sellerName, branded: personalBranding});
  const {state: totals, retry} = useDraftTotals(draft);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [line, setLine] = useState<{id: number; fresh: boolean} | null>(null);
  const [removed, setRemoved] = useState<Removed | null>(null);
  // What was typed but not added yet outlives its sheet.
  const [search, setSearch] = useState('');
  const [newField, setNewField] = useState('');
  const [leaving, setLeaving] = useState<Step | null>(null);
  // Kept when the sheet closes, so trying again after an unknown result cannot send the same email twice.
  const [sendNumber] = useState<SendNumber>(() => {
    const number = {current: crypto.randomUUID() as string, next: () => (number.current = crypto.randomUUID())};
    return number;
  });
  const followClient = useClientDesign(premium && user && personalBranding ? user.id : null, edit);

  const due = addDays(draft.issueDate, draft.termsDays);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const inclusive = draft.lines.some(item => item.tax_inclusive);
  const editingIndex = draft.lines.findIndex(item => item.id === line?.id);
  const savedSource = paid && user && capabilities?.complete_drafts_configured && !draft.pendingSave ? draft.cloud?.id : undefined;
  const canEmail = Boolean(paid && user && ready && !draft.legacy && !exceedsSavedPriceLimit(draft) &&
    (capabilities?.invoice_email_configured || capabilities?.mailboxes_configured));
  const closeSheet = () => setSheet(null);
  /** A dialog reports that it closed a moment later, so it may only clear its own step, never the next one. */
  const stop = (step: Step) => () => setLeaving(now => now === step ? null : now);
  const toPlans = () => { setSheet(null); navigate({view: 'premium'}); };

  function chooseClient({id, name, email}: Contact) {
    const same = draft.clientName === name ? fields.customer : null;
    edit(now => ({...now, customer: {...emptyParty, ...same, name, email: email || same?.email || ''}}), {clientName: name});
    void followClient({id, name, email}, kept);
  }

  function changeCurrency(currency: string) {
    if (!isDraftCurrency(currency)) return;
    const digits = currencyDigits(currency) ?? 2;
    const zero = digits ? '0.' + '0'.repeat(digits) : '0';
    remember({...draft, currency, lines: draft.lines.map(item => ({
      ...item, unit_price: /^0(?:\.0+)?$/.test(item.unit_price) ? zero : priceAtCurrencyPrecision(item.unit_price, currency),
    }))});
  }

  const newLine = () => setLine({id: addLine(), fresh: true});
  /** A line that was added and left empty would print as an item without a price. */
  function closeLine() {
    const item = draft.lines[editingIndex];
    if (line?.fresh && item && draft.lines.length > 1 && isBlankDraftLine([item])) removeLine(item.id);
    setLine(null);
  }
  function removeItem(item: DraftLine) {
    setRemoved({line: item, index: editingIndex});
    removeLine(item.id);
    setLine(null);
  }
  const undo: Note | undefined = removed ? {id: removed.line.id, undo: true, text: removed.line.description ? `Removed “${removed.line.description}”.` : 'Item removed.'} : undefined;

  /** Kept for later invoices too. A draft that already has its own sender details gets the name there. */
  function nameSender(name: string) {
    saveDraftSender(name);
    if (draft.snapshot) edit(now => ({...now, sender: {...(now.sender ?? emptyParty), name},
      ...(now.presentation ? {presentation: {...now.presentation, sender_label: name}} : {})}));
    setLeaving('review');
  }

  return <section className="editor" aria-labelledby="editor-title">
    <PageHeader title={draft.cloud ? 'Saved draft' : 'New invoice'} subtitle={<SaveState state={saveState}/>}/>
    <h2 id="editor-title" className="visually-hidden">Invoice draft</h2>
    {saveState === 'unavailable' && <p role="alert" className="card panel-card">This device can’t save your changes. Keep this page open until your invoice is sent or saved.</p>}
    {draft.legacy && <p className="card panel-card">This older record contains only the currency, quantities and prices. Review and complete its missing details before saving a new draft.</p>}
    <div className="editor-grid">
      <div className="editor-form">
        {locked && <p className="field-hint">Standard replaces the previous design for this Free download. Your original draft stays intact.</p>}
        <button type="button" className="card bill-to" onClick={() => setSheet('client')}>
          <span className="bill-to-text"><small>Bill to</small> <strong>{draft.clientName || 'Choose a client'}</strong>
            {(fields.customer?.email || !draft.clientName) && <span>{fields.customer?.email || 'Pick one from your list or type a new name'}</span>}</span>
          <Icon as={Pencil} size={17}/>
        </button>
        <LineItems totals={totals} onOpen={id => setLine({id, fresh: false})} onAdd={newLine}/>
        <TotalParts currency={draft.currency} totals={totals} inclusive={inclusive}/>
        <EditorOptions draft={draft} fields={fields} due={due} onOpen={setSheet}
          designName={personalBranding || user ? template?.name ?? fields.presentation?.design?.name ?? 'Standard' : null}/>
        {/* Follow-up scheduling works for every draft; the label names the design the invoice uses. */}
        {paid && <InvoiceSchedule draft={draft} due={due} templateName={template?.name ?? fields.presentation?.design?.name ?? 'Standard design'}
          {...(savedSource ? {onRecurring: () => onRecurring(savedSource)} : {})}/>}
        {paid && user && draft.cloud && capabilities?.draft_privacy_configured === true && !ready &&
          <button type="button" className="button secondary block" onClick={() => setLeaving('review')}>Manage saved draft</button>}
        <p className="fine-print">Draft estimate only. Vayad calculates totals online.</p>
        <EditorBar currency={draft.currency} totals={totals} onRetry={retry} onReview={() => setLeaving(invoiceMark(fields) ? 'review' : 'name')}>
          <UndoNote note={undo} close={() => setRemoved(null)} onUndo={() => { if (removed) restoreLine(removed.line, removed.index); setRemoved(null); }}/>
        </EditorBar>
      </div>
      <EditorPreview draft={draft} fields={fields} totals={totals} due={due} branded={personalBranding} seller={sellerName} logo={logo}/>
    </div>

    {sheet === 'client' && <ClientSheet owner={user?.id ?? null} sample={clientNames} name={draft.clientName} fields={kept} search={search} onSearch={setSearch}
      onChoose={chooseClient} onEdit={(name, customer) => edit(now => ({...now, customer}), {clientName: name})} onClose={closeSheet}/>}
    {sheet === 'dates' && <DatesSheet onCurrency={changeCurrency} onClose={closeSheet}/>}
    {sheet === 'design' && <DesignSheet kept={kept} fields={fields} sellerName={sellerName} onEdit={edit} onPlans={toPlans} onClose={closeSheet}
      content={pageContent({draft, fields, due, totals, logo})}/>}
    {sheet === 'pay' && <PaySheet kept={kept} profile={profile} premium={premium} offersPlans={user !== null} onEdit={edit} onPlans={toPlans} onClose={closeSheet}/>}
    {sheet === 'notes' && <NotesSheet notes={draft.notes} policies={kept.policies ?? ''} onNotes={notes => update({notes})}
      onPolicies={policies => edit(now => ({...now, policies: policies || null}))} onPlans={toPlans} onClose={closeSheet}/>}
    {sheet === 'sender' && <SenderSheet fields={kept} newField={newField} onNewField={setNewField} onEdit={edit} onClose={closeSheet}/>}
    {line && editingIndex >= 0 && <LineSheet index={editingIndex} totals={totals} canAdd={draft.lines.length < MOST_LINES} onAdd={newLine} onRemove={removeItem} onClose={closeLine}/>}

    {leaving === 'name' && <SenderDialog onClose={stop('name')} onName={nameSender} {...(personalBranding ? {onLogo: () => navigate({view: 'welcome'})} : {})}/>}
    <ReviewDialog open={leaving === 'review'} onClose={stop('review')} draft={draft} totals={totals} user={user} sellerName={sellerName} sellerLogo={logo} branded={personalBranding} due={due}
      fields={fields} completeEnabled={paid && capabilities?.complete_drafts_configured === true}
      legacyEnabled={paid && capabilities !== null && capabilities.complete_drafts_configured !== true}
      privacyEnabled={paid && capabilities?.draft_privacy_configured === true} onShare={() => setLeaving('share')}/>
    {paid && <ShareDialog documentVersion={draft} assertDocument={assertDraftCurrent} open={leaving === 'share'} onClose={stop('share')} fileName="draft-estimate" subtitle={(draft.clientName || 'No client') + ' · Draft estimate'}
      subject="Draft estimate" text={estimateText(draft, totals)}
      draftDownload={user && ready && !draft.legacy && <DraftPdfDownload owner={user.id} draft={draft} fields={fields}/>}
      {...(canEmail ? {onEmail: () => setLeaving('email')} : {})}/>}
    {canEmail && leaving === 'email' && <Suspense fallback={null}><EmailDialog draft={draft} fields={fields} number={sendNumber} assertDocument={assertDraftCurrent}
      onClose={stop('email')} onSent={() => { setLeaving(null); sendNumber.next(); }}
      onConnect={() => { setLeaving(null); navigate({view: 'settings', section: 'connected'}); }}/></Suspense>}
  </section>;
}

function SaveState({state}: {state: ReturnType<typeof useDraft>['saveState']}) {
  return <span role="status" className="draft-save-state">
    {state === 'saved' && <DispatchMark mode="fold"/>}{state === 'saving' && <DispatchMark mode="plane"/>}
    {state === 'saving' ? 'Saving…' : state === 'unavailable' ? 'Not saved on this device' : state === 'saved' ? 'Saved on this device' : 'Saves on this device as you type'}
  </span>;
}
