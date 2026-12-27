import {Activity, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Pencil} from 'lucide-react';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {addDays, isBlankDraftLine, priceAtCurrencyPrecision, useDraft, useDraftTotals, type DraftLine} from '../../lib/draft';
import {currencyDigits, isDraftCurrency} from '../../lib/markets';
import {navigate} from '../../lib/router';
import {emptyParty, type SnapshotFields} from '../../lib/snapshotFields';
import {useWorkspaceData} from '../../lib/workspace';
import {InvoiceSchedule} from '../automation/InvoiceSchedule';
import {UndoNote, type Note} from '../automation/UndoNote';
import type {Contact} from '../clients/contacts';
import {ProfileMissing} from '../settings/ProfileFailed';
import {ClientSheet} from './ClientSheet';
import {DatesSheet} from './DatesSheet';
import {DesignSheet} from './DesignSheet';
import {EditorBar, TotalParts} from './EditorBar';
import {EditorOptions, type OptionSheet} from './EditorOptions';
import {EditorPreview} from './EditorPreview';
import {invoiceMark} from './invoiceMark';
import {LineItems} from './LineItems';
import {LineSheet} from './LineSheet';
import {useNextNumber} from './nextNumber';
import {NotesSheet} from './NotesSheet';
import {NumberSheet} from './NumberSheet';
import {pageContent} from './pageContent';
import {PaySheet} from './PaySheet';
import {ReviewPage} from './ReviewPage';
import {SenderDialog} from './SenderDialog';
import {SenderSheet} from './SenderSheet';
import type {Missing} from './StillMissing';
import {TitleSheet} from './TitleSheet';
import {useClientDesign} from './useClientDesign';
import {useCutOffSave} from './useCutOffSave';
import type {SendNumber} from './useDraftEmail';
import {useInvoiceFields} from './useInvoiceFields';
import {useReviewStep} from './useReviewStep';
import './editor.css';

const MOST_LINES = 50;
type Sheet = 'client' | OptionSheet;
interface Removed { line: DraftLine; index: number }

/** The invoice being written, in the order people think of it: who, what, when, how it looks and how to pay. */
export function InvoiceEditor({user, clientNames, sellerName, personalBranding, onRecurring}: {
  user: User | null; clientNames: readonly string[]; sellerName: string; personalBranding: boolean; onRecurring: (id: string) => void;
}) {
  const {draft, update, addLine, removeLine, restoreLine, remember, saveState, saveDraftSender, takeNumber, saveInvoiceTitle} = useDraft();
  const {capabilities} = useWorkspaceData();
  const {complete_drafts_configured: complete} = capabilities ?? {};
  // Another invoice turned out to have this number.
  const [used, setUsed] = useState('');
  const own = draft.snapshot?.draft_number?.trim() ?? '';
  const {next, ask: askNumber} = useNextNumber(personalBranding && complete && user ? user.id : null, !own || own === used);
  const {fields, kept, edit, template, locked, premium, paid, profile, logo} = useInvoiceFields({sellerName, branded: personalBranding, next});
  const {state: totals, retry} = useDraftTotals(draft);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [line, setLine] = useState<{id: number; fresh: boolean} | null>(null);
  const [removed, setRemoved] = useState<Removed | null>(null);
  // What was typed but not added yet outlives its sheet.
  const [search, setSearch] = useState('');
  const [newField, setNewField] = useState('');
  const [naming, setNaming] = useState(false);
  const {reviewing, openReview, closeReview} = useReviewStep();
  // Kept when the sheet closes, so trying again after an unknown result cannot send the same email twice.
  const [sendNumber] = useState<SendNumber>(() => {
    const number = {current: crypto.randomUUID() as string, next: () => (number.current = crypto.randomUUID())};
    return number;
  });
  useCutOffSave(user && complete ? user.id : null);
  const designs = premium && user && personalBranding ? user.id : null;
  useClientDesign(designs, draft, edit);

  const due = addDays(draft.issueDate, draft.termsDays);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const inclusive = draft.lines.some(item => item.tax_inclusive);
  const editingIndex = draft.lines.findIndex(item => item.id === line?.id);
  const savedSource = paid && user && complete && !draft.pendingSave ? draft.cloud?.id : undefined;
  // A page without a name or logo has no sender, so the review first asks who the invoice is from.
  const named = invoiceMark(fields) !== null;
  const closeSheet = () => setSheet(null);
  const toPlans = () => { setSheet(null); navigate({view: 'premium'}); };

  function chooseClient({id, name, email}: Contact) {
    const same = draft.clientName === name ? fields.customer : null;
    edit(now => ({...now, customer: {...emptyParty, ...same, name, email: email || same?.email || ''}}), {clientName: name, designOf: designs && !draft.cloud ? id : undefined});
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
  /** Goes back to the invoice with the sheet open that holds what the review found missing. */
  function fix(what: Missing) {
    closeReview();
    const [first] = draft.lines;
    if (what === 'client') setSheet('client');
    else if (first) setLine({id: first.id, fresh: false});
  }
  function removeItem(item: DraftLine) {
    setRemoved({line: item, index: editingIndex});
    removeLine(item.id);
    setLine(null);
  }
  const undo: Note | undefined = removed ? {id: removed.line.id, undo: true, text: removed.line.description ? `Removed “${removed.line.description}”.` : 'Item removed.'} : undefined;

  /** Kept for later invoices too. An invoice that already has its own sender details gets the name there. */
  function nameSender(name: string) {
    saveDraftSender(name);
    if (draft.snapshot) edit(now => ({...now, sender: {...(now.sender ?? emptyParty), name},
      ...(now.presentation ? {presentation: {...now.presentation, sender_label: name}} : {})}));
    setNaming(false);
    openReview();
  }

  function setTitle(title: string) {
    edit(now => ({...now, document_title: title || null}));
    saveInvoiceTitle(title);
  }
  const setNumber = (number: string) => edit(now => ({...now, draft_number: number}));
  function numberUsed(number: string) {
    setUsed(number);
    askNumber();
    setSheet('number');
  }
  /** Without an account that counts, an invoice takes its number when it goes out, and the next one counts on from it. */
  function keepNumber(): SnapshotFields {
    const number = fields.draft_number?.trim() || (draft.cloud ? '' : next ?? '');
    if (!number) return fields;
    if (kept.draft_number !== number) setNumber(number);
    takeNumber(number);
    return {...fields, draft_number: number};
  }

  const page = {draft, fields, totals, due, branded: personalBranding, seller: sellerName, logo};
  const nameDialog = naming && <SenderDialog onClose={() => setNaming(false)} onName={nameSender} {...(personalBranding ? {onLogo: () => navigate({view: 'welcome'})} : {})}/>;
  const designSheet = sheet === 'design' && <DesignSheet kept={kept} fields={fields} sellerName={sellerName} onEdit={change => edit(change, {designOf: undefined})} onPlans={toPlans} onClose={closeSheet}
    content={pageContent({draft, fields, due, totals, logo})}/>;
  const numberSheet = sheet === 'number' && <NumberSheet number={fields.draft_number ?? ''} next={next} used={used} saved={draft.cloud !== undefined} onNumber={setNumber} onClose={closeSheet}/>;
  const review = reviewing && (named || draft.cloud !== undefined);

  return <>
    {review && <ReviewPage {...page} user={user} number={sendNumber} named={named} onName={() => setNaming(true)} onEdit={closeReview} onFix={fix} onDesign={() => setSheet('design')}
      onNumberUsed={numberUsed} onKeepNumber={keepNumber}/>}
    {/* The editor stays behind the review, so nothing chosen or typed in it is lost on the way there and back. */}
    <Activity mode={review ? 'hidden' : 'visible'}>
    <section className="editor" aria-labelledby="editor-title" tabIndex={-1}>
    <PageHeader title={draft.cloud ? 'Saved invoice' : 'New invoice'} subtitle={<SaveState state={saveState}/>}/>
    <h2 id="editor-title" className="visually-hidden">Your invoice</h2>
    {saveState === 'unavailable' && <p role="alert" className="card panel-card">This device can’t save your changes. Keep this page open until your invoice is sent or saved.</p>}
    {personalBranding && <ProfileMissing/>}
    {draft.legacy && <p className="card panel-card">This older invoice has only its currency, quantities and prices. Fill in what is missing, then save it.</p>}
    <div className="editor-grid">
      <div className="editor-form">
        {locked && <p className="field-hint">Your download uses the Standard design. The design you chose stays with your invoice.</p>}
        <button type="button" className="card bill-to" onClick={() => setSheet('client')}>
          <span className="bill-to-text"><small>Bill to</small> <strong>{draft.clientName || 'Choose a client'}</strong>
            {(fields.customer?.email || !draft.clientName) && <span>{fields.customer?.email || 'Pick one from your list or type a new name'}</span>}</span>
          <Icon as={Pencil} size={17}/>
        </button>
        <LineItems totals={totals} onOpen={id => setLine({id, fresh: false})} onAdd={newLine}/>
        <TotalParts currency={draft.currency} totals={totals} inclusive={inclusive}/>
        <EditorOptions draft={draft} fields={fields} due={due} onOpen={setSheet}
          designName={personalBranding || user ? template?.name ?? fields.presentation?.design?.name ?? 'Standard' : null}/>
        {/* Follow-up scheduling works for every invoice; the label names the design the invoice uses. */}
        {paid && <InvoiceSchedule draft={draft} due={due} templateName={template?.name ?? fields.presentation?.design?.name ?? 'Standard design'}
          {...(savedSource ? {onRecurring: () => onRecurring(savedSource)} : {})}/>}
        {paid && user && draft.cloud && capabilities?.draft_privacy_configured === true && !ready &&
          <button type="button" className="button secondary block" onClick={openReview}>Manage saved invoice</button>}
        <EditorBar currency={draft.currency} totals={totals} onRetry={retry} onReview={() => named ? openReview() : setNaming(true)}>
          <UndoNote note={undo} close={() => setRemoved(null)} onUndo={() => { if (removed) restoreLine(removed.line, removed.index); setRemoved(null); }}/>
        </EditorBar>
      </div>
      <EditorPreview {...page}/>
    </div>

    {sheet === 'client' && <ClientSheet owner={user?.id ?? null} sample={clientNames} name={draft.clientName} fields={kept} search={search} onSearch={setSearch}
      onChoose={chooseClient} onEdit={(name, customer) => edit(now => ({...now, customer}), {clientName: name, ...(name === draft.clientName ? {} : {designOf: undefined})})} onClose={closeSheet}/>}
    {sheet === 'title' && <TitleSheet title={kept.document_title ?? ''} onTitle={setTitle} onClose={closeSheet}/>}
    {sheet === 'dates' && <DatesSheet onCurrency={changeCurrency} onClose={closeSheet}/>}
    {sheet === 'pay' && <PaySheet kept={kept} profile={profile} premium={premium} offersPlans={user !== null} onEdit={edit} onPlans={toPlans} onClose={closeSheet}/>}
    {sheet === 'notes' && <NotesSheet notes={draft.notes} policies={kept.policies ?? ''} onNotes={notes => update({notes})}
      onPolicies={policies => edit(now => ({...now, policies: policies || null}))} onPlans={toPlans} onClose={closeSheet}/>}
    {sheet === 'sender' && <SenderSheet fields={kept} newField={newField} onNewField={setNewField} onEdit={edit} onClose={closeSheet}/>}
    {line && editingIndex >= 0 && <LineSheet index={editingIndex} totals={totals} canAdd={draft.lines.length < MOST_LINES} onAdd={newLine} onRemove={removeItem} onClose={closeLine}/>}
    </section>
    </Activity>
    {designSheet}{numberSheet}{nameDialog}
  </>;
}

function SaveState({state}: {state: ReturnType<typeof useDraft>['saveState']}) {
  return <span role="status" className="draft-save-state">
    {state === 'saved' && <DispatchMark mode="fold"/>}{state === 'saving' && <DispatchMark mode="plane"/>}
    {state === 'saving' ? 'Saving…' : state === 'unavailable' ? 'Not saved on this device' : state === 'saved' ? 'Saved on this device' : 'Saves on this device as you type'}
  </span>;
}
