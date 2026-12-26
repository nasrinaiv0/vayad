import {Download, FileText, Share2} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {FoxChase} from '../../components/ui/FoxChase';
import {Icon} from '../../components/ui/primitives';
import {deliver, useShareAccess} from '../share/shareAccess';
import type {PdfState} from './useDraftPdf';
import './pdfSheet.css';

const size = (bytes: number) => bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The PDF from the first second to the last: being made, ready to share or save, or what went wrong. */
export function PdfSheet({state, assertDocument, onMake, onSave, onClose}: {
  state: Exclude<PdfState, {at: 'idle'}>; assertDocument: () => void; onMake: () => void; onSave: (file: File) => void; onClose: () => void;
}) {
  const access = useShareAccess({open: true, version: state.at, assertDocument, onStale: onClose});
  const share = (file: File) => void access.share(async approved => {
    await approved;
    await deliver(() => navigator.share({files: [file]}), 'This app could not take the PDF. Save it instead.');
  });

  if (state.at === 'making') return <Dialog open size="sm" onClose={onClose} title="Your PDF"
    footer={<button type="button" className="button secondary block" onClick={onClose}>Cancel</button>}>
    <div className="pdf-sheet">
      <p role="status">Making your PDF…</p>
      <span className="pdf-progress" role="progressbar" aria-label="Making your PDF"/>
      <p className="fine-print">Vayad processes your invoice to make the PDF.</p>
    </div>
  </Dialog>;

  if (state.at === 'failed') return <Dialog open size="sm" onClose={onClose} title="Your PDF"
    footer={<div className="button-row stretch"><button type="button" className="button secondary" onClick={onClose}>Close</button>
      <button type="button" className="button primary" data-autofocus onClick={onMake}>Try again</button></div>}>
    <p role="alert">{state.message}</p>
  </Dialog>;

  const {file, canShare, busy, saved, message} = state;
  const problem = message || access.message;
  const saveButton = <button type="button" className={canShare || saved ? 'button secondary' : 'button primary'} disabled={busy} onClick={() => onSave(file)}>
    <Icon as={Download} size={18}/>{saved ? 'Save again' : 'Save'}</button>;
  return <Dialog open size="sm" onClose={onClose} title="Your PDF"
    footer={<div className="button-row stretch">
      {saveButton}
      {canShare ? <button type="button" className="button primary" aria-disabled={access.checking} onClick={() => share(file)}><Icon as={Share2} size={18}/>Share</button>
        : saved && <button type="button" className="button primary" onClick={onClose}>Done</button>}
    </div>}>
    <div className="pdf-sheet">
      {saved && <FoxChase moment="success"/>}
      <p className="pdf-file"><Icon as={FileText} size={20}/><span><strong>{file.name}</strong> <small>{size(file.size)}</small></span></p>
      <p role={message ? 'alert' : 'status'}>{problem || (saved === 'saved' ? 'PDF saved.' : saved === 'started' ? 'Download started.' : busy ? 'Saving…' : 'Your PDF is ready.')}</p>
    </div>
  </Dialog>;
}
