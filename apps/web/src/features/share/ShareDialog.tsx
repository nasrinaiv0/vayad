import {useState} from 'react';
import {Copy, Ellipsis, FileText, Mail, MessageCircle, Printer, Send} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, type IconType} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';

interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
  fileName: string;
  subtitle: string;
  subject: string;
  text: string;
}

type Format = 'PDF' | 'DOCX' | 'PNG' | 'XLSX';
const FORMATS: readonly Format[] = ['PDF', 'DOCX', 'PNG', 'XLSX'];

/**
 * Permission-aware share sheet. Only destinations that genuinely work are enabled; opening
 * another app is never recorded as "sent" or "delivered".
 */
export function ShareDialog({open, onClose, fileName, subtitle, subject, text}: ShareDialogProps) {
  const [format, setFormat] = useState<Format>('PDF');
  const [message, setMessage] = useState('');
  const toast = useToast();
  const canShare = typeof navigator.share === 'function';
  const encoded = encodeURIComponent(text);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage('');
      toast('Copied to clipboard');
    } catch {
      setMessage('Copy is unavailable. Select the text below instead.');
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
    window.setTimeout(() => window.print(), 50);
  }

  const destinations: Array<{label: string; icon: IconType; tone: string; href?: string; onClick?: () => void; disabled?: boolean}> = [
    {label: 'Email', icon: Mail, tone: 'blue', href: `mailto:?subject=${encodeURIComponent(subject)}&body=${encoded}`},
    {label: 'WhatsApp', icon: MessageCircle, tone: 'green', href: `https://wa.me/?text=${encoded}`},
    {label: 'Telegram', icon: Send, tone: 'sky', href: `https://t.me/share/url?url=${encodeURIComponent('https://vayad.app')}&text=${encoded}`},
    {label: 'Print', icon: Printer, tone: 'gray', onClick: print},
    {label: 'Copy text', icon: Copy, tone: 'gray', onClick: () => void copy()},
    {label: 'More', icon: Ellipsis, tone: 'gray', onClick: () => void shareNative(), disabled: !canShare},
  ];

  return <Dialog open={open} onClose={() => { setMessage(''); onClose(); }} title="Share invoice" size="md">
    <div className="share-file">
      <span className="row-icon"><Icon as={FileText} size={20}/></span>
      <span className="row-main"><strong>{fileName}.{format.toLowerCase()}</strong><small>{subtitle}</small></span>
    </div>
    <p className="field-label" id="share-format-label">Export format</p>
    <div className="format-grid" role="radiogroup" aria-labelledby="share-format-label">
      {FORMATS.map(item => <button type="button" role="radio" key={item} aria-checked={format === item} disabled={item !== 'PDF'} onClick={() => setFormat(item)}>
        {item}{item !== 'PDF' && <span className="soon">Soon</span>}
      </button>)}
    </div>
    <hr/>
    <p className="field-label" id="share-using">Share using</p>
    <ul className="share-grid" aria-labelledby="share-using">
      {destinations.map(item => <li key={item.label}>
        {item.href
          ? <a className="share-target" href={item.href} target={item.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer"><span className={'share-icon tone-' + item.tone}><Icon as={item.icon} size={22}/></span>{item.label}</a>
          : <button type="button" className="share-target" onClick={item.onClick} disabled={item.disabled}><span className={'share-icon tone-' + item.tone}><Icon as={item.icon} size={22}/></span>{item.label}</button>}
      </li>)}
    </ul>
    <p role="status" className="field-hint">{message}</p>
    <p className="fine-print">PDF opens your browser's print dialog (“Save as PDF”). Destinations depend on this device; opening one doesn't mark the invoice as sent.</p>
  </Dialog>;
}
