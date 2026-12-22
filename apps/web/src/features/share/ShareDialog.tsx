import {FoxChase} from '../../components/ui/FoxChase';
import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {useSubscription} from '../../lib/entitlement';
import {useHash} from '../../lib/router';
import {Copy, Ellipsis, FileText, Mail, MessageCircle, Printer, Send} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, type IconType} from '../../components/ui/primitives';

interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
  fileName: string;
  subtitle: string;
  subject: string;
  text: string;
  /** When the document is not on this page (e.g. a list row), the PDF action opens it instead of printing. */
  onOpenDocument?: () => void;
  draftDownload?: ReactNode;
  documentVersion?: object;
}

/** The approved public address of Vayad: Telegram requires a link, and it must never be localhost or a preview URL. */
const PUBLIC_URL = 'https://vayad.nasrinai.com';

/** How long the print dialog may keep the temporary title if the browser never fires afterprint. */
const TITLE_RESTORE_MS = 60_000;

/** A file name every platform accepts: letters and digits in any script, dot, dash, underscore; never empty. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-{2,}/g, '-')
    .slice(0, 80).replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || 'vayad-document';
}

/** A closed sheet may have left the page before the browser is ready to print. */
export function useDocumentPrint(version: unknown) {
  const {assertCurrent} = useDeviceRecords();
  const paid = useSubscription();
  const hash = useHash();
  const cancel = useRef<(() => void) | null>(null);

  useLayoutEffect(() => () => cancel.current?.(), [assertCurrent, paid, hash, version]);

  return (fileName: string, close?: () => void) => {
    cancel.current?.();
    if (!paid) return;
    let timer: number | undefined;
    let originalTitle: string | undefined;
    const title = safeFileName(fileName);
    const stop = () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', stop);
      document.removeEventListener('visibilitychange', stop);
      window.removeEventListener('afterprint', stop);
      if (originalTitle !== undefined && document.title === title) document.title = originalTitle;
      cancel.current = null;
    };
    const print = () => {
      if (document.hidden || location.hash !== hash) return stop();
      // Storage events and the React logout render can lag behind this timer.
      try { assertCurrent(); } catch { return stop(); }
      document.removeEventListener('visibilitychange', stop);
      originalTitle = document.title;
      document.title = title;
      window.addEventListener('afterprint', stop);
      timer = window.setTimeout(stop, TITLE_RESTORE_MS);
      try { window.print(); } catch { stop(); }
    };
    cancel.current = stop;
    window.addEventListener('pagehide', stop);
    if (!close) return print();
    document.addEventListener('visibilitychange', stop);
    timer = window.setTimeout(print, 50);
    close();
  };
}

/**
 * Browser print and an optional draft download are separate from sharing a plain-text summary.
 * Messaging apps receive only that summary. Opening another app is never
 * recorded as "sent" or "delivered".
 */
export function ShareDialog({open, onClose, fileName, subtitle, subject, text, onOpenDocument, draftDownload, documentVersion}: ShareDialogProps) {
  const printDocument = useDocumentPrint(documentVersion ?? fileName);
  const [message, setMessage] = useState('');
  const canShare = typeof navigator.share === 'function';
  const encoded = encodeURIComponent(text);
  const file = safeFileName(fileName) + '.pdf';

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage('Summary copied');
    } catch {
      setMessage('Copy is unavailable on this device.');
    }
  }
  async function shareNative() {
    try {
      await navigator.share({title: subject, text});
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setMessage('The system share menu is unavailable.');
    }
  }

  const destinations: Array<{label: string; icon: IconType; tone: string; href?: string; onClick?: () => void}> = [
    {label: 'Email', icon: Mail, tone: 'blue', href: `mailto:?subject=${encodeURIComponent(subject)}&body=${encoded}`},
    {label: 'WhatsApp', icon: MessageCircle, tone: 'green', href: `https://wa.me/?text=${encoded}`},
    {label: 'Telegram', icon: Send, tone: 'sky', href: `https://t.me/share/url?url=${encodeURIComponent(PUBLIC_URL)}&text=${encoded}`},
    {label: 'Copy summary', icon: Copy, tone: 'gray', onClick: () => void copy()},
  ];
  if (canShare) destinations.push({label: 'More', icon: Ellipsis, tone: 'gray', onClick: () => void shareNative()});

  return <Dialog open={open} onClose={() => { setMessage(''); onClose(); }} title="Share invoice" size="md">
    {open && <FoxChase moment="share"/>}
    <div className="share-file">
      <span className="row-icon"><Icon as={FileText} size={20}/></span>
      <span className="row-main"><strong>{file}</strong><small>{subtitle}</small></span>
    </div>
    {onOpenDocument
      ? <><button type="button" className="button primary block share-pdf" onClick={() => { onClose(); onOpenDocument(); }}>
          <Icon as={Printer} size={18}/>Open to save as PDF</button>
        <p className="fine-print">Opens this invoice, where “Save as PDF or print” prints exactly this document.</p></>
      : <><button type="button" className="button primary block share-pdf" onClick={() => printDocument(fileName, onClose)}>
          <Icon as={Printer} size={18}/>Save as PDF or print
        </button>
        <p className="fine-print">Opens your device’s print dialog for the document on this page. Choose “Save as PDF” to keep or attach the file.</p></>}
    {draftDownload}
    <hr/>
    <p className="field-label" id="share-using">Send a text summary</p>
    <ul className="share-grid" aria-labelledby="share-using">
      {destinations.map(item => <li key={item.label}>
        {item.href
          ? <a className="share-target" href={item.href} target={item.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer"><span className={'share-icon tone-' + item.tone}><Icon as={item.icon} size={22}/></span>{item.label}</a>
          : <button type="button" className="share-target" onClick={item.onClick}><span className={'share-icon tone-' + item.tone}><Icon as={item.icon} size={22}/></span>{item.label}</button>}
      </li>)}
    </ul>
    <p role="status" className="field-hint">{message}</p>
    <p className="fine-print">These send the summary text, not the PDF. Opening an app doesn’t mark the invoice as sent. Word, image and spreadsheet exports aren’t available.</p>
  </Dialog>;
}
