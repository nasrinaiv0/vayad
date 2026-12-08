import {useEffect, useState, type FormEvent} from 'react';
import {Search, Sparkles} from 'lucide-react';
import {Aries} from '../../Aries';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {isAbort, isObject, postJson} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {askAries, failureOf, type LiveFailure} from './liveAssistant';
import {parseRequest, type DraftProposal, type NavigateTarget, type Proposal} from './proposal';

interface AssistantDialogProps {
  prompt: string | null;
  onClose: () => void;
  currency: DraftCurrency;
  knownClients: readonly string[];
  onApprove: (proposal: DraftProposal) => void;
  onNavigate: (target: NavigateTarget) => void;
  /** Signed-in account that may use Aries AI, when the service offers it; otherwise on-device only. */
  liveOwner: string | null;
}

type Answer =
  | {status: 'thinking'}
  | {status: 'ready'; proposal: Proposal; source: 'model' | 'device'; failure?: LiveFailure};

const FALLBACK_NOTE: Record<LiveFailure, string> = {
  session: 'Sign in again to use Aries AI. Here is the on-device suggestion.',
  limit: 'You’ve asked Aries AI a lot in a short time. Here is the on-device suggestion; try again in a few minutes.',
  unavailable: 'Aries AI is unavailable right now. Here is the on-device suggestion.',
};

export function AssistantDialog({prompt, onClose, currency, knownClients, onApprove, onNavigate, liveOwner}: AssistantDialogProps) {
  const [question, setQuestion] = useState(prompt ?? '');
  const [followUp, setFollowUp] = useState('');
  const [declined, setDeclined] = useState(false);
  const [subtotal, setSubtotal] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer>({status: 'thinking'});
  useEffect(() => { if (prompt) { setQuestion(prompt); setDeclined(false); } }, [prompt]);

  // Ask Aries AI when available; the rule-based parser answers offline or if the service can't.
  useEffect(() => {
    if (!question) return undefined;
    const device = (): Proposal => parseRequest(question, knownClients);
    if (!liveOwner) { setAnswer({status: 'ready', proposal: device(), source: 'device'}); return undefined; }
    const controller = new AbortController();
    setAnswer({status: 'thinking'});
    askAries(liveOwner, question, currency, knownClients, controller.signal)
      .then(proposal => setAnswer({status: 'ready', proposal, source: 'model'}))
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setAnswer({status: 'ready', proposal: device(), source: 'device', failure: failureOf(error)});
      });
    return () => controller.abort();
    // knownClients only refines matching; asking again when it changes would repeat a paid request.
  }, [question, liveOwner, currency]); // eslint-disable-line react-hooks/exhaustive-deps

  const proposal = answer.status === 'ready' ? answer.proposal : null;

  // The subtotal always comes from the totals service, never from the model.
  useEffect(() => {
    setSubtotal(null);
    if (proposal?.kind !== 'draft') return undefined;
    const controller = new AbortController();
    postJson('/api/v1/draft/invoice-totals', {currency, items: [{description: proposal.description, quantity: proposal.quantity, unit: proposal.unit, unit_price: proposal.unitPrice}]},
      (v): v is {subtotal: string} => isObject(v) && typeof v.subtotal === 'string', controller.signal)
      .then(r => setSubtotal(r.subtotal)).catch((e: unknown) => { if (!isAbort(e)) setSubtotal(''); });
    return () => controller.abort();
  }, [proposal, currency]);

  function ask(event: FormEvent) {
    event.preventDefault();
    if (!followUp.trim() || answer.status === 'thinking') return;
    setQuestion(followUp.trim().slice(0, 500));
    setFollowUp('');
    setDeclined(false);
  }

  const live = liveOwner !== null;
  return <Dialog open={prompt !== null} onClose={onClose} title="Aries assistant" size="md">
    <div className="assistant">
      <div className="bubble user">{question}</div>
      <div className="assistant-reply">
        <span className="assistant-avatar"><Aries/></span>
        <div className="assistant-body" aria-live="polite" aria-busy={answer.status === 'thinking'}>
          {answer.status === 'thinking' && <p className="assistant-thinking"><span className="visually-hidden">Aries is thinking…</span><i/><i/><i/></p>}
          {answer.status === 'ready' && answer.failure && <p className="fine-print assistant-note">{FALLBACK_NOTE[answer.failure]}</p>}
          {proposal?.kind === 'draft' && !declined && <>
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
          {proposal?.kind === 'draft' && declined && <p>Okay, I discarded that proposal. Nothing was changed.</p>}
          {proposal?.kind === 'navigate' && <><p>I can take you there.</p><button type="button" className="button secondary" onClick={() => onNavigate(proposal.target)}>{proposal.label}</button></>}
          {proposal?.kind === 'answer' && <p className="assistant-answer">{proposal.text}</p>}
          {proposal?.kind === 'unknown' && <p>{answer.status === 'ready' && answer.source === 'model'
            ? 'I can help you draft invoices, find invoices and clients, browse templates or set up reminders. Try “Invoice Horizon Studio for 3 hours of design at ₱1,500”.'
            : 'I can’t answer that offline yet. Try “Create a consulting invoice for Horizon Studio, 3 hours × ₱1,500” or “Set up payment reminders”.'}</p>}
        </div>
      </div>
      <form className="follow-up" onSubmit={ask}>
        <Icon as={Search} size={17}/>
        <label className="visually-hidden" htmlFor="assistant-follow">Ask a follow-up</label>
        <input id="assistant-follow" value={followUp} onChange={e => setFollowUp(e.target.value)} placeholder="Ask a follow-up…" maxLength={500} autoComplete="off"/>
      </form>
      {live && answer.status === 'ready' && answer.source === 'model'
        ? <p className="fine-print assistant-source"><Icon as={Sparkles} size={13}/>Aries AI via OpenRouter with zero data retention. What you type here is sent to the AI model, so leave out anything you would not share; your saved clients, invoices and profile are never sent. AI can be wrong; nothing is created without your review.</p>
        : <p className="fine-print">On-device assistant: rule-based, no AI model and no data sharing. Nothing is issued or sent without your review.</p>}
    </div>
  </Dialog>;
}
