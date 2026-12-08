import {useEffect, useState, type FormEvent} from 'react';
import {Search} from 'lucide-react';
import {Aries} from '../../Aries';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {isAbort, isObject, postJson} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {parseRequest, type DraftProposal, type Proposal} from './proposal';

interface AssistantDialogProps {
  prompt: string | null;
  onClose: () => void;
  currency: DraftCurrency;
  knownClients: readonly string[];
  onApprove: (proposal: DraftProposal) => void;
  onNavigate: (target: 'invoices' | 'clients' | 'templates' | 'automation') => void;
}

export function AssistantDialog({prompt, onClose, currency, knownClients, onApprove, onNavigate}: AssistantDialogProps) {
  const [question, setQuestion] = useState(prompt ?? '');
  const [followUp, setFollowUp] = useState('');
  const [declined, setDeclined] = useState(false);
  const [subtotal, setSubtotal] = useState<string | null>(null);
  useEffect(() => { if (prompt) { setQuestion(prompt); setDeclined(false); } }, [prompt]);
  const proposal: Proposal = parseRequest(question, knownClients);

  useEffect(() => {
    setSubtotal(null);
    if (proposal.kind !== 'draft') return undefined;
    const controller = new AbortController();
    postJson('/api/v1/draft/invoice-totals', {currency, items: [{description: proposal.description, quantity: proposal.quantity, unit: proposal.unit, unit_price: proposal.unitPrice}]},
      (v): v is {subtotal: string} => isObject(v) && typeof v.subtotal === 'string', controller.signal)
      .then(r => setSubtotal(r.subtotal)).catch((e: unknown) => { if (!isAbort(e)) setSubtotal(''); });
    return () => controller.abort();
    // Recalculate only when the parsed proposal changes.
  }, [question, currency]); // eslint-disable-line react-hooks/exhaustive-deps

  function ask(event: FormEvent) {
    event.preventDefault();
    if (!followUp.trim()) return;
    setQuestion(followUp.trim().slice(0, 500));
    setFollowUp('');
    setDeclined(false);
  }

  return <Dialog open={prompt !== null} onClose={onClose} title="Aries assistant" size="md">
    <div className="assistant">
      <div className="bubble user">{question}</div>
      <div className="assistant-reply">
        <span className="assistant-avatar"><Aries/></span>
        <div className="assistant-body">
          {proposal.kind === 'draft' && !declined && <>
            <p>I prepared a draft for your review.</p>
            <div className="card proposal">
              <strong>Invoice draft</strong>
              <small>{proposal.client || 'Client not set'} · {proposal.description}</small>
              <div className="proposal-line"><span>{proposal.quantity}{proposal.unit ? ' ' + proposal.unit : ''} × {formatDecimal(currency, proposal.unitPrice)}</span>
                <strong className="amount">{subtotal === null ? '…' : subtotal ? formatDecimal(currency, subtotal) : '—'}</strong></div>
              <small className="tone-warning">Tax requires verification</small>
            </div>
            <div className="button-row stretch">
              <button type="button" className="button primary" onClick={() => onApprove(proposal)}>Review draft</button>
              <button type="button" className="button secondary" onClick={() => setDeclined(true)}>Decline</button>
            </div>
          </>}
          {proposal.kind === 'draft' && declined && <p>Okay, I discarded that proposal. Nothing was changed.</p>}
          {proposal.kind === 'navigate' && <><p>I can take you there.</p><button type="button" className="button secondary" onClick={() => onNavigate(proposal.target)}>{proposal.label}</button></>}
          {proposal.kind === 'unknown' && <p>I can’t answer that offline yet. Try “Create a consulting invoice for Horizon Studio, 3 hours × ₱1,500” or “Set up payment reminders”.</p>}
        </div>
      </div>
      <form className="follow-up" onSubmit={ask}>
        <Icon as={Search} size={17}/>
        <label className="visually-hidden" htmlFor="assistant-follow">Ask a follow-up</label>
        <input id="assistant-follow" value={followUp} onChange={e => setFollowUp(e.target.value)} placeholder="Ask a follow-up…" maxLength={500} autoComplete="off"/>
      </form>
      <p className="fine-print">Offline assistant: rule-based, no AI model and no data sharing. Nothing is issued or sent without your review.</p>
    </div>
  </Dialog>;
}
