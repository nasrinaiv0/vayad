import {Dialog} from '../../components/ui/Dialog';

/** Asks once. The number stands in the question, so the wrong row is noticed in time. */
export function DeleteInvoice({number, busy = false, error = '', onClose, onDelete}: {
  number: string | null | undefined; busy?: boolean; error?: string; onClose: () => void; onDelete: () => void;
}) {
  return <Dialog open size="sm" title={number ? `Delete invoice ${number}?` : 'Delete this invoice?'} onClose={onClose} busy={busy}
    description="Its earlier versions, its recorded payments and its schedules are deleted too. You can’t undo this."
    footer={<>{error && <p role="alert" className="inline-error">{error}</p>}
      <div className="button-row stretch"><button type="button" className="button secondary" data-autofocus disabled={busy} onClick={onClose}>Keep invoice</button>
        <button type="button" className="button danger" disabled={busy} onClick={onDelete}>{busy ? 'Deleting…' : 'Delete'}</button></div></>}><></></Dialog>;
}
