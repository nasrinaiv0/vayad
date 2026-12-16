import {useMemo, useRef, useState, type ReactNode} from 'react';
import {ClipboardPaste, Download, FileSpreadsheet, Plus, Sparkles} from 'lucide-react';
import {Dialog} from '../../../components/ui/Dialog';
import {FoxChase} from '../../../components/ui/FoxChase';
import {Icon} from '../../../components/ui/primitives';
import type {Draft} from '../../../lib/draft';
import {useSubscription} from '../../../lib/entitlement';
import {findTableStart} from './analyze';
import {ImportAnalysis, type DraftedInvoice} from './ImportAnalysis';
import {ImportTable} from './ImportTable';
import {FIELDS, guessMapping, looksLikeHeader, parseDelimited, toLines, type Field, type ImportedLine, type Mapping} from './table';
import './lineImport.css';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_DRAFT_LINES = 50;
const CSV_HEADER = FIELDS.map(field=>field.label).join(',')+'\n';
const MAX_PASTE = 200_000;

type Stage =
  | {step: 'choose'; error: string}
  | {step: 'paste'; text: string; error: string}
  | {step: 'reading'; name: string}
  | {step: 'review'; source: string; rows: string[][]; pasted?: string};

/** Import line items from a CSV or Excel file, or cells pasted from Google Sheets or Excel. */
export function LineImportDialog({currency, room, current, replacing, onImport, onCreate, onClose}: {
  currency: string; room: number; current: Draft; replacing: boolean;
  onImport: (lines: ImportedLine[]) => void; onCreate: (invoice: DraftedInvoice) => void; onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>({step: 'choose', error: ''});

  const fileInput = useRef<HTMLInputElement>(null);

  async function openFile(file: File) {
    if (file.size > MAX_FILE_BYTES) { setStage({step: 'choose', error: 'That file is over 2 MB. Import a smaller sheet.'}); return; }
    setStage({step: 'reading', name: file.name});
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const {readFirstSheet} = await import('./xlsx');
        const {rows, sheet} = await readFirstSheet(await file.arrayBuffer());
        review(rows, `${file.name} · ${sheet}`);
      } else if (/\.xls$/i.test(file.name)) {
        setStage({step: 'choose', error: 'Older .xls workbooks cannot be read here. In Excel, save it as .xlsx or CSV.'});
      } else if (/\.(csv|tsv|txt)$/i.test(file.name)) {
        review(parseDelimited(await file.text()), file.name);
      } else setStage({step:'choose',error:'Choose a CSV, TSV, text or Excel (.xlsx) file.'});
    } catch (error) {
      setStage({step: 'choose', error: error instanceof Error && error.name === 'SpreadsheetError'
        ? error.message : 'That file could not be read. Save it as CSV and try again.'});
    }
  }

  function review(rows: string[][], source: string) {
    if (!rows.length) { setStage({step: 'choose', error: 'That sheet has no rows to import.'}); return; }
    setStage({step: 'review', source, rows});
  }

  const back = <button type="button" className="button ghost" onClick={() => setStage(
    stage.step === 'review' && stage.pasted !== undefined
      ? {step:'paste',text:stage.pasted,error:''}
      : {step:'choose',error:''}
  )}>Back</button>;

  if (stage.step === 'review') return <Review stage={stage} currency={currency} room={room} back={back} onClose={onClose} onImport={onImport}
    current={current} replacing={replacing} onCreate={onCreate}/>;

  if (stage.step === 'paste') return <Dialog open onClose={onClose} title="Paste from a spreadsheet" size="sm"
    footer={<div className="button-row stretch">{back}
      <button type="button" className="button primary" disabled={!stage.text.trim() || stage.text.length > MAX_PASTE} onClick={() => {
        const rows = parseDelimited(stage.text);
        if (!rows.length) setStage({...stage, error: 'Nothing to import. Copy the cells again and paste them here.'});
        else setStage({step:'review', rows, source:'Pasted cells', pasted:stage.text});
      }}>Preview</button></div>}>
    <div className="form-stack">
      <p className="field-hint">Copy rows from Sheets or Excel. Include the column names if you have them.</p>
      <label className="field"><span className="field-label">Cells</span>
        <textarea data-autofocus rows={5} className="import-paste" spellCheck={false} value={stage.text} placeholder="Paste your cells here"
          onChange={e => setStage({...stage, text:e.target.value, error:e.target.value.length > MAX_PASTE ? 'Paste fewer rows or choose a file instead.' : ''})}/>
      </label>
      {stage.error && <p role="alert" className="inline-error">{stage.error}</p>}
    </div>
  </Dialog>;

  const reading = stage.step === 'reading';
  return <Dialog open onClose={onClose} title="Import line items" size="sm" busy={reading}>
    <div className="import-choose">
      <div className="import-intro">
        <div><strong>Up to {room} {room === 1 ? 'item' : 'items'}</strong>
          <p>Review each row before adding it to your invoice.</p></div>
        <FoxChase moment="import"/>
      </div>
      <input type="file" hidden ref={fileInput} disabled={reading} aria-label="Spreadsheet file"
        accept=".csv,.tsv,.txt,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void openFile(file); }}/>
      <div className="import-sources">
        <button type="button" className="import-source choose-file" disabled={reading} onClick={()=>fileInput.current?.click()}>
          <Icon as={FileSpreadsheet} size={26}/>
          <strong>Choose file</strong>
          <small>CSV, TSV or Excel</small>
        </button>
        <button type="button" className="import-source" disabled={reading} onClick={()=>setStage({step:'paste',text:'',error:''})}>
          <Icon as={ClipboardPaste} size={26}/>
          <strong>Paste cells</strong>
          <small>Sheets or Excel</small>
        </button>
      </div>
      {stage.step === 'choose' && stage.error && <p role="alert" className="inline-error">{stage.error}</p>}
      <p className="import-limit" role="status">{reading ? 'Reading ' + stage.name + '…' : 'Files up to 2 MB · First sheet only'}</p>
      <div className="import-tools">
        <details>
          <summary><Icon as={Plus} size={17}/>Column guide</summary>
          <div className="import-guide">
            <p><strong>Unit price is required.</strong> Quantity defaults to 1.</p>
            <p>Optional columns include {FIELDS.filter(f=>!f.required).map(f=>f.label).join(', ')}.</p>
            <p>Live sync is unavailable. Copy cells from Google Sheets or Microsoft Excel (OneDrive), or save a CSV or .xlsx file.</p>
          </div>
        </details>
        <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(CSV_HEADER)} download="vayad-line-items.csv"
          aria-label="Download blank CSV"><Icon as={Download} size={17}/>Blank CSV</a>
      </div>
    </div>
  </Dialog>;
}

function Review({stage, currency, room, back, onClose, onImport, current, replacing, onCreate}: {
  stage: Extract<Stage, {step: 'review'}>; currency: string; room: number; back: ReactNode; onClose: () => void;
  onImport: (lines: ImportedLine[]) => void; current: Draft; replacing: boolean; onCreate: (invoice: DraftedInvoice) => void;
}) {
  // Title rows above the table ("Invoice for Haven Coffee") are invoice details, not items.
  const start = useMemo(() => findTableStart(stage.rows), [stage.rows]);
  const table = useMemo(() => stage.rows.slice(start), [stage.rows, start]);
  const [hasHeader, setHasHeader] = useState(() => looksLikeHeader(table[0] ?? []));
  const [mapping, setMapping] = useState<Mapping>(() => guessMapping(table, looksLikeHeader(table[0] ?? [])));
  const paid = useSubscription();
  const [analyzing, setAnalyzing] = useState(false);
  const width = Math.max(...table.map(r => r.length));
  const columns = Array.from({length: width}, (_, i) => hasHeader && table[0]?.[i] ? table[0][i] : 'Column ' + String.fromCharCode(65 + (i % 26)));
  const result = useMemo(() => toLines(table, mapping, hasHeader, room, start + 1), [table, mapping, hasHeader, room, start]);
  // A new invoice replaces the draft, so it can use the full line limit.
  const whole = useMemo(() => toLines(table, mapping, hasHeader, MAX_DRAFT_LINES, start + 1), [table, mapping, hasHeader, start]);
  const count = result.lines.length;
  const set = (field: Field, index: number) => setMapping(old => ({...old, [field]: index}));

  if (paid && analyzing) return <ImportAnalysis rows={stage.rows} start={start} lines={whole.lines} skipped={whole.skipped.length + whole.truncated}
    unitPriceColumn={mapping.unit_price} source={stage.source} current={current} replacing={replacing} onClose={onClose} onCreate={onCreate}
    back={<button type="button" className="button ghost" onClick={() => setAnalyzing(false)}>Back</button>}/>;

  return <Dialog open onClose={onClose} title="Review import" description={stage.source} size="lg"
    footer={<div className="button-row stretch">{back}
      <button type="button" className="button primary" disabled={!count} onClick={() => { onImport(result.lines); onClose(); }}>
        {count ? `Add ${count} ${count === 1 ? 'item' : 'items'}` : 'Nothing to add'}</button></div>}>
    <div className="form-stack">
      {paid && whole.lines.length > 0 && <button type="button" className="nasrin-card" onClick={() => setAnalyzing(true)}>
        <span className="nasrin-icon"><Icon as={Sparkles} size={18}/></span>
        <span className="nasrin-text"><strong>Analyze with NasrinAI</strong>
          <small>Find the client, currency and dates, check the totals and draft the whole invoice.</small></span>
      </button>}
      <p role="status" className="import-summary">
        <strong>{count} {count === 1 ? 'item' : 'items'} ready</strong>
        {result.skipped.length ? ` · ${result.skipped.length} ${result.skipped.length === 1 ? 'row' : 'rows'} skipped` : ''}
        {result.truncated ? ` · ${result.truncated} over the 50-item limit` : ''}
      </p>
      <ImportTable rows={result.rows} currency={currency}/>
      <details className="draft-extra import-columns" open={mapping.unit_price < 0}>
        <summary>Columns</summary>
        <div className="form-stack">
          <label className="check-row"><input type="checkbox" checked={hasHeader} onChange={e => {
            setHasHeader(e.target.checked);
            setMapping(guessMapping(table, e.target.checked));
          }}/>First row has column titles</label>
          <div className="import-mapping">
            {FIELDS.map(({field, label, required}) => <label key={field} className="field">
              <span className="field-label">{label}{required ? '' : ' (optional)'}</span>
              <select aria-label={label} value={mapping[field]} onChange={e => set(field, Number(e.target.value))}>
                <option value={-1}>{required ? 'Choose a column' : 'Not in this sheet'}</option>
                {columns.map((name, i) => <option key={i} value={i}>{name}</option>)}
              </select>
            </label>)}
          </div>
        </div>
      </details>
      <p className="fine-print">Totals are calculated by the Vayad service after you add the items.</p>
    </div>
  </Dialog>;
}
