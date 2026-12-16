import {FoxChase} from '../../components/ui/FoxChase';
import {useState, type ReactNode} from 'react';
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

/** The page's own title, kept across overlapping print requests so it is always restored. */
let titleBeforePrint: string | null = null;

/**
 * Prints the document on screen. Browsers name a "Save as PDF" file after the page title, so the
 * title is the document's safe file name for the duration of the print dialog only.
 */
export function printDocument(fileName: string): void {
  titleBeforePrint ??= document.title;
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    if (titleBeforePrint !== null) document.title = titleBeforePrint;
    titleBeforePrint = null;
    window.removeEventListener('afterprint', restore);
  };
  document.title = safeFileName(fileName);
  window.addEventListener('afterprint', restore);
  window.setTimeout(restore, TITLE_RESTORE_MS);
  window.print();
}

/**
 * Browser print and an optional draft download are separate from sharing a plain-text summary.
 * Messaging apps receive only that summary. Opening another app is never
 * recorded as "sent" or "delivered".
 */
export function ShareDialog({open, onClose, fileName, subtitle, subject, text, onOpenDocument, draftDownload}: ShareDialogProps) {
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
  function print() {
    onClose();
    // Let the dialog close first so it is not part of the printed page.
    window.setTimeout(() => printDocument(fileName), 50);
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
      : <><button type="button" className="button primary block share-pdf" onClick={print}>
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
