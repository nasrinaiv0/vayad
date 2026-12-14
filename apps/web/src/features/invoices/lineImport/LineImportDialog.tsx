import {useMemo, useState, type ReactNode} from 'react';
import {ChevronLeft, ClipboardPaste, FileSpreadsheet, Link2} from 'lucide-react';
import {Dialog} from '../../../components/ui/Dialog';
import {Badge, Icon} from '../../../components/ui/primitives';
import {formatDecimal} from '../../../lib/format';
import {FIELDS, guessMapping, looksLikeHeader, parseDelimited, toLines, type Field, type ImportedLine, type Mapping} from './table';
import './lineImport.css';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const SAMPLE_CSV = 'Description,Quantity,Unit,Unit price,Discount %,Tax %\nBrand identity,1,project,12000,0,12\nMenu design,2,page,1750,10,12\n';

type Stage =
  | {step: 'choose'; error: string}
  | {step: 'paste'; text: string; error: string}
  | {step: 'reading'; name: string}
  | {step: 'review'; source: string; rows: string[][]};

/** Import line items from a CSV or Excel file, or cells pasted from Google Sheets or Excel. */
export function LineImportDialog({currency, room, onImport, onClose}: {
  currency: string; room: number; onImport: (lines: ImportedLine[]) => void; onClose: () => void;
}) {
  const [stage, setStage] = useState<Stage>({step: 'choose', error: ''});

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
      } else review(parseDelimited(await file.text()), file.name);
    } catch (error) {
      setStage({step: 'choose', error: error instanceof Error && error.name === 'SpreadsheetError'
        ? error.message : 'That file could not be read. Save it as CSV and try again.'});
    }
  }

  function review(rows: string[][], source: string) {
    if (!rows.length) { setStage({step: 'choose', error: 'That sheet has no rows to import.'}); return; }
    setStage({step: 'review', source, rows});
  }

  const back = <button type="button" className="button ghost" onClick={() => setStage({step: 'choose', error: ''})}><Icon as={ChevronLeft} size={17}/>Back</button>;

  if (stage.step === 'review') return <Review stage={stage} currency={currency} room={room} back={back} onClose={onClose} onImport={onImport}/>;

  if (stage.step === 'paste') return <Dialog open onClose={onClose} title="Paste from a spreadsheet" size="sm"
    footer={<div className="button-row stretch">{back}
      <button type="button" className="button primary" disabled={!stage.text.trim()} onClick={() => {
        const rows = parseDelimited(stage.text);
        if (!rows.length) setStage({...stage, error: 'Nothing to import. Copy the cells again and paste them here.'});
        else review(rows, 'Pasted cells');
      }}>Preview</button></div>}>
    <div className="form-stack">
      <p className="field-hint">In Google Sheets or Excel, select the rows (with their column titles if you have them), copy, and paste below.</p>
      <label className="field"><span className="field-label">Cells</span>
        <textarea data-autofocus rows={7} className="import-paste" spellCheck={false} value={stage.text} placeholder={'Description\tQuantity\tUnit price\nBrand identity\t1\t12000'}
          onChange={e => setStage({...stage, text: e.target.value.slice(0, 200_000), error: ''})}/>
      </label>
      {stage.error && <p role="alert" className="inline-error">{stage.error}</p>}
    </div>
  </Dialog>;

  const reading = stage.step === 'reading';
  return <Dialog open onClose={onClose} title="Import line items" size="sm" busy={reading}>
    <div className="form-stack import-choose">
      <ul className="card grouped import-sources">
        <li>
          <label className={'import-source' + (reading ? ' is-busy' : '')}>
            <span className="row-icon"><Icon as={FileSpreadsheet} size={18}/></span>
            <span className="import-source-text"><strong>{reading ? 'Reading ' + stage.name + '…' : 'Upload a file'}</strong>
              <small>CSV or Excel (.xlsx), up to 2 MB</small></span>
            <input type="file" className="visually-hidden" disabled={reading} data-autofocus
              accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void openFile(file); }}/>
          </label>
        </li>
        <li>
          <button type="button" className="import-source" disabled={reading} onClick={() => setStage({step: 'paste', text: '', error: ''})}>
            <span className="row-icon"><Icon as={ClipboardPaste} size={18}/></span>
            <span className="import-source-text"><strong>Paste from a spreadsheet</strong><small>Copy cells in Google Sheets or Excel</small></span>
          </button>
        </li>
      </ul>
      {stage.step === 'choose' && stage.error && <p role="alert" className="inline-error">{stage.error}</p>}

      <section aria-labelledby="import-connect" className="import-connect">
        <h3 id="import-connect" className="block-title">Connected spreadsheets</h3>
        <ul className="card grouped">
          {['Google Sheets', 'Microsoft Excel (OneDrive)'].map(name => <li key={name} className="grouped-row" aria-disabled="true">
            <span className="row-icon"><Icon as={Link2} size={18}/></span>
            <span className="grouped-label"><strong>{name}</strong><small>Keep line items in sync with a sheet</small></span>
            <Badge>Needs setup</Badge>
          </li>)}
        </ul>
        <p className="fine-print">Live connections need account approval and aren’t switched on yet. Until then, download the sheet as CSV or Excel, or paste its cells.</p>
      </section>
      <p className="fine-print">Columns Vayad reads: Description, Quantity, Unit, Unit price, Discount % and Tax %. <a
        href={'data:text/csv;charset=utf-8,' + encodeURIComponent(SAMPLE_CSV)} download="vayad-line-items-sample.csv">Download a sample CSV</a></p>
    </div>
  </Dialog>;
}

function Review({stage, currency, room, back, onClose, onImport}: {
  stage: Extract<Stage, {step: 'review'}>; currency: string; room: number; back: ReactNode; onClose: () => void; onImport: (lines: ImportedLine[]) => void;
}) {
  const [hasHeader, setHasHeader] = useState(() => looksLikeHeader(stage.rows[0] ?? []));
  const [mapping, setMapping] = useState<Mapping>(() => guessMapping(stage.rows, looksLikeHeader(stage.rows[0] ?? [])));
  const width = Math.max(...stage.rows.map(r => r.length));
  const columns = Array.from({length: width}, (_, i) => hasHeader && stage.rows[0]?.[i] ? stage.rows[0][i] : 'Column ' + String.fromCharCode(65 + (i % 26)));
  const result = useMemo(() => toLines(stage.rows, mapping, hasHeader, room), [stage.rows, mapping, hasHeader, room]);
  const count = result.lines.length;
  const set = (field: Field, index: number) => setMapping(old => ({...old, [field]: index}));
  const money = (value: string) => /^\d+(\.\d+)?$/.test(value) ? formatDecimal(currency, value) : value;

  return <Dialog open onClose={onClose} title="Review import" description={stage.source} size="sm"
    footer={<div className="button-row stretch">{back}
      <button type="button" className="button primary" disabled={!count} onClick={() => { onImport(result.lines); onClose(); }}>
        {count ? `Add ${count} ${count === 1 ? 'item' : 'items'}` : 'Nothing to add'}</button></div>}>
    <div className="form-stack">
      <label className="check-row"><input type="checkbox" checked={hasHeader} onChange={e => {
        setHasHeader(e.target.checked);
        setMapping(guessMapping(stage.rows, e.target.checked));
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
      <p role="status" className="import-summary">
        <strong>{count} {count === 1 ? 'item' : 'items'} ready</strong>
        {result.skipped.length ? ` · ${result.skipped.length} ${result.skipped.length === 1 ? 'row' : 'rows'} skipped` : ''}
        {result.truncated ? ` · ${result.truncated} over the 50-item limit` : ''}
      </p>
      {count > 0 && <ol className="card list-card import-preview" aria-label="Preview">
        {result.lines.slice(0, 5).map((line, i) => <li key={i}>
          <span className="import-preview-text"><strong>{line.description || 'Item ' + (i + 1)}</strong>
            <small>{line.quantity}{line.unit ? ' ' + line.unit : ''} × {money(line.unit_price)}{line.discount_percent !== '0' ? ` · −${line.discount_percent}%` : ''}{line.tax_percent !== '0' ? ` · tax ${line.tax_percent}%` : ''}</small></span>
        </li>)}
        {count > 5 && <li className="import-more">and {count - 5} more</li>}
      </ol>}
      {result.skipped.length > 0 && <details className="draft-extra">
        <summary>Why rows were skipped</summary>
        <ul className="import-skipped">{result.skipped.slice(0, 20).map(s => <li key={s.row}>Row {s.row}: {s.reason}</li>)}</ul>
      </details>}
      <p className="fine-print">Totals are calculated by the Vayad service after you add the items.</p>
    </div>
  </Dialog>;
}
