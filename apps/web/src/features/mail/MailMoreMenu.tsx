import {useEffect, useId, useRef, useState} from 'react';
import {Ellipsis} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Glide} from '../../components/ui/Glide';
import {Icon} from '../../components/ui/primitives';
import type {Membership} from '../automation/collection';
import {disconnectMailbox, mailError, PROVIDER_HOST, PROVIDER_NAME, type MailProvider, type Mailbox} from './mailApi';
import type {Notice} from './mailHooks';

/** The page's overflow: refresh, and disconnect every account for this provider (confirmed first). */
export function MailMoreMenu({provider, member, boxes, onReload, onNotice}: {
  provider: MailProvider; member: Membership; boxes: Mailbox[]; onReload: () => void; onNotice: (n: Notice) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node) || !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
  }, [open]);

  async function disconnectAll() {
    setBusy(true);
    const failed = (await Promise.allSettled(boxes.map(box => disconnectMailbox(member, box.id, new AbortController().signal))))
      .filter(r => r.status === 'rejected');
    setBusy(false);
    setConfirming(false);
    const first = failed[0];
    onNotice(first ? {tone: 'danger', text: mailError(first.reason)} : {tone: 'positive', text: `All ${PROVIDER_NAME[provider]} accounts disconnected.`});
    onReload();
  }

  return <div className="mail-more" ref={root}>
    <button type="button" className="icon-button" aria-label="More options" aria-haspopup="menu" aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(v => !v)}><Icon as={Ellipsis} size={20}/></button>
    {open && <div className="quick-menu mail-menu" role="menu" id={id}>
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onReload(); }}>Refresh</button>
      <button type="button" role="menuitem" className="danger" disabled={!boxes.length} onClick={() => { setOpen(false); setConfirming(true); }}>
        Disconnect all accounts</button>
      <Glide to="pointed"/>
    </div>}
    {confirming && <Dialog open size="sm" busy={busy} onClose={() => setConfirming(false)} title={`Disconnect all ${PROVIDER_NAME[provider]} accounts?`}
      description={`${boxes.length} account${boxes.length === 1 ? '' : 's'} in ${member.name}. Vayad deletes its stored access. Workflows using them stop sending.`}>
      <p className="fine-print">To remove Vayad completely, also remove it from each {PROVIDER_HOST[provider]} account’s connected apps.</p>
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void disconnectAll()}>{busy ? 'Disconnecting…' : 'Disconnect all'}</button>
      </div>
    </Dialog>}
  </div>;
}
