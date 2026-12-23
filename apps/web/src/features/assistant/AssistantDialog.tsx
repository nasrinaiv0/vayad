import {useEffect, useState, type FormEvent} from 'react';
import {Search, Sparkles} from 'lucide-react';
import {Aries} from '../../Aries';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {isAbort} from '../../lib/api';
import {usePlanRequest} from '../../lib/planRequest';
import {isTotals, type DraftCurrency, type Totals} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {askAries, failureOf, helpTopic, type LiveFailure} from './liveAssistant';
import {NAVIGATE_LABEL, parseRequest, type DraftProposal, type NavigateTarget, type Proposal} from './proposal';

interface AssistantDialogProps {
  prompt: string | null;
  onClose: () => void;
  currency: DraftCurrency;
  knownClients: readonly string[];
  onApprove: (proposal: DraftProposal) => void;
  onNavigate: (target: NavigateTarget) => void;
  /** Opens the template designer with the person's description. Nothing is sent until they choose Create designs. */
  onDesign: ((description: string) => void) | null;
  /** Signed-in account that may use Aries AI, when the service offers it; otherwise on-device only. */
  liveOwner: string | null;
  allowHelp: boolean;
  setAllowHelp: (state:boolean)=>void;
}

type Answer =
  | {status: 'thinking'}
  | {status: 'ready'; proposal: Proposal; source: 'model' | 'device'; failure?: LiveFailure};

const FALLBACK_NOTE: Record<LiveFailure, string> = {
  session: 'Sign in again to use Aries AI. Here is the on-device suggestion.',
  limit: 'You’ve reached the hourly help limit. Here is the on-device suggestion.',
  unavailable: 'Aries AI is unavailable right now. Here is the on-device suggestion.',
};

export function AssistantDialog({prompt, onClose, currency, knownClients, onApprove, onNavigate, onDesign, liveOwner, allowHelp, setAllowHelp}: AssistantDialogProps) {
  const [question, setQuestion] = useState(prompt ?? '');
  const [followUp, setFollowUp] = useState('');
  const [declined, setDeclined] = useState(false);
  const [quote, setQuote] = useState<{proposal: DraftProposal; currency: DraftCurrency; subtotal: string}>();
  const request = usePlanRequest();
  const [answer, setAnswer] = useState<Answer>({status: 'thinking'});
  useEffect(() => { if (prompt) { setQuestion(prompt); setDeclined(false); } }, [prompt]);

  const [dismissed,setDismissed] = useState(false);
  const topic = helpTopic(question);
  const canDesign = onDesign !== null;
  useEffect(() => {
    if (!question) return undefined;
    const device = (): Proposal => {
      if (topic) return {kind:'answer',text:topic[1]};
      const parsed = parseRequest(question, knownClients);
      return parsed.kind === 'design' && !canDesign ? {kind:'navigate', target:'templates', label:NAVIGATE_LABEL.templates} : parsed;
    };
    if (!liveOwner || !allowHelp || !topic) { setAnswer({status: 'ready', proposal: device(), source: 'device'}); return undefined; }
    const controller = new AbortController();
    setAnswer({status: 'thinking'});
    askAries(liveOwner, question, currency, controller.signal)
      .then(proposal => { if (!controller.signal.aborted) setAnswer({status: 'ready', proposal, source: 'model'}); })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setAnswer({status: 'ready', proposal: device(), source: 'device', failure: failureOf(error)});
      });
    return () => controller.abort();
    // knownClients only refines matching; asking again when it changes would repeat a paid request.
  }, [question, liveOwner, currency, allowHelp, topic, canDesign]); // eslint-disable-line react-hooks/exhaustive-deps

  const proposal = answer.status === 'ready' ? answer.proposal : null;

  const subtotal = quote && quote.proposal === proposal && quote.currency === currency ? quote.subtotal : null;

  // The subtotal always comes from the totals service, never from the model.
  useEffect(() => {
    setQuote(undefined);
    if (proposal?.kind !== 'draft') return undefined;
    const controller = new AbortController();
    request('/api/v1/draft/invoice-totals',
      (v): v is Totals => isTotals(v, currency, [false]), controller.signal,
      {currency, items: [{description: proposal.description, quantity: proposal.quantity, unit: proposal.unit, unit_price: proposal.unitPrice}]})
      .then(r => { if (!controller.signal.aborted) setQuote({proposal, currency, subtotal: r.subtotal}); })
      .catch((e: unknown) => { if (!controller.signal.aborted && !isAbort(e)) setQuote({proposal, currency, subtotal: ''}); });
    return () => controller.abort();
  }, [proposal, currency, request]);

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
          {proposal?.kind === 'design' && onDesign && <><p>I can design that template. You choose before anything changes.</p>
            <button type="button" className="button primary" onClick={() => onDesign(proposal.description)}>Open the designer</button></>}
          {proposal?.kind === 'answer' && <p className="assistant-answer">{proposal.text}</p>}
          {proposal?.kind === 'unknown' && <p>{answer.status === 'ready' && answer.source === 'model'
            ? 'I can design invoice templates, draft invoices, find invoices and clients or set up reminders.'
            : 'I can’t answer that offline yet. Try “Design a botanical template”.'}</p>}
        </div>
      </div>
      {live && topic && !allowHelp && !dismissed && <div className="card panel-card">
        <h3>Optional AI help</h3>
        <p>For this visit, send only preset questions about drafting, templates and printing to OpenRouter through its configured zero-retention route. Drafts and free-form requests stay out of the model.</p>
        <div className="button-row">
          <button className="button secondary" type="button" onClick={()=>setDismissed(true)}>Keep on device</button>
          <button className="button primary" type="button" onClick={()=>setAllowHelp(true)}>Allow generic help</button>
        </div>
      </div>}
      <form className="follow-up" onSubmit={ask}>
        <Icon as={Search} size={17}/>
        <label className="visually-hidden" htmlFor="assistant-follow">Ask a follow-up</label>
        <input id="assistant-follow" value={followUp} onChange={e => setFollowUp(e.target.value)} placeholder="Ask a follow-up…" maxLength={500} autoComplete="off"/>
      </form>
      {live && answer.status === 'ready' && answer.source === 'model'
        ? <p className="fine-print assistant-source"><Icon as={Sparkles} size={13}/>AI help via OpenRouter. Only the preset question goes to the model. Check its answer. Turn this off in Settings under AI preferences.</p>
        : <p className="fine-print">On-device assistant: rule-based. No draft goes to an AI model. Vayad checks totals on the server.</p>}
    </div>
  </Dialog>;
}
