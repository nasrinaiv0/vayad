import {useState, type ReactNode} from 'react';
import {Sparkles} from 'lucide-react';
import {Aries as Fox} from '../../Aries';
import {Icon} from '../../components/ui/primitives';
import {DesignReply} from './DesignReply';
import {DraftReply} from './DraftReply';
import {helpTopic} from './liveAssistant';
import type {Chat, Message} from './model';
import type {DraftProposal, NavigateTarget} from './proposal';
import type {Aries} from './useAries';
import type {Chats} from './useChats';

export interface ChatActions {
  onDraft: (proposal: DraftProposal) => void; onNavigate: (target: NavigateTarget) => void; onUnlock: () => void; onSetup: () => void;
}
const LOOKS = [
  ['Botanical', 'Sage green leaves with fine gold lines'],
  ['Art deco', 'Art deco, black and brass with fan shapes'],
  ['Watercolor', 'Soft blue watercolor wash, light and airy'],
  ['Studio grid', 'Clean geometric grid for a design studio'],
] as const;
const ASKS = [
  ['Draft an invoice', 'Create a consulting invoice, 3 hours x 1500'],
  ['How do I make a draft?', 'How do I make a draft?'],
  ['How do I print a draft?', 'How do I print a draft?'],
] as const;

/** What a new chat shows: what Aries can do and a few ways to begin. A tap sends that message. */
export function ChatWelcome({chat, onDesign, onAsk}: {chat: Chat; onDesign: (() => void) | null; onAsk: (text: string) => void}) {
  const design = chat.mode === 'design';
  return <div className="chat-welcome">
    <span className="chat-fox" aria-hidden="true"><img src="/fox/welcome.webp" alt="" width={112} height={112} decoding="async"/></span>
    <h2>{design ? 'Describe your invoice' : 'What can I do for you?'}</h2>
    <p>{design ? 'Tell me the colors, mood or pattern. I’ll draw three templates you can change by chatting.' : `I can ${onDesign ? 'design your invoice, ' : ''}draft an invoice from a sentence and find things in Vayad.`}</p>
    <div className="chat-ideas" role="group" aria-label="Ideas">
      {!design && onDesign && <button type="button" className="chip" onClick={onDesign}>Design a template</button>}
      {(design ? LOOKS : ASKS).map(([label, text]) => <button type="button" key={label} className="chip" onClick={() => onAsk(text)}>{label}</button>)}
    </div>
  </div>;
}

export function ChatMessages({chat, chats, aries, backgrounds, help, actions}: {
  chat: Chat; chats: Chats; aries: Aries; backgrounds: boolean; actions: ChatActions;
  /** Null when AI help isn't offered or is already allowed. */
  help: {allow: () => void} | null;
}) {
  const [dismissed, setDismissed] = useState(false);
  const working = aries.working(chat);
  const asked = chat.messages.filter(message => message.kind === 'person').at(-1);
  const topic = asked && helpTopic(asked.text) ? asked.text : null;

  const reply = (message: Exclude<Message, {kind: 'person'}>): ReactNode => {
    switch (message.kind) {
      case 'text': return <>
        {message.note && <p className="fine-print">{message.note}</p>}
        <p className="chat-text">{message.text}</p>
        {message.link && <div className="chat-actions"><button type="button" className="button secondary" onClick={() => message.link && actions.onNavigate(message.link.target)}>{message.link.label}</button></div>}
        {message.source === 'model' && <p className="fine-print chat-source"><Icon as={Sparkles} size={13}/>AI help via OpenRouter. Only the preset question was sent. Check its answer.</p>}
      </>;
      case 'draft': return <DraftReply proposal={message.proposal} currency={message.currency} declined={message.declined}
        onReview={() => actions.onDraft(message.proposal)} onDecline={() => chats.edit(chat, {...message, declined: true})}/>;
      case 'offer': return <>
        <p>I can design that. You choose before anything changes.</p>
        <div className="chat-actions"><button type="button" className="button primary" disabled={working !== null} onClick={() => aries.design(chat, message.look)}>Create designs</button></div>
        <DesignNotice/>
      </>;
      case 'designs': return <DesignReply message={message} aries={aries} backgrounds={backgrounds} onUnlock={actions.onUnlock} onSetup={actions.onSetup}
        onChoose={index => chats.edit(chat, {...message, index})}/>;
      case 'problem': return <>
        <p role="alert">{message.text}</p>
        {message.retry !== null && <div className="chat-actions"><button type="button" className="button secondary" disabled={working !== null} onClick={() => message.retry !== null && aries.design(chat, message.retry)}>Try again</button></div>}
      </>;
    }
  };

  return <>
    {chat.messages.map(message => message.kind === 'person'
      ? <p key={message.id} className="chat-person">{message.text}</p>
      : <div key={message.id} className="chat-reply"><span className="chat-avatar" aria-hidden="true"><Fox/></span><div>{reply(message)}</div></div>)}
    {working && <div className="chat-reply" role="status"><span className="chat-avatar" aria-hidden="true"><Fox/></span>
      <p className="chat-working">{working === 'designing' ? 'Creating designs…' : <span className="visually-hidden">Aries is thinking…</span>}<i/><i/><i/></p></div>}
    {help && topic && !working && !dismissed && <section className="chat-consent" aria-labelledby="chat-consent-title">
      <h3 id="chat-consent-title">Optional AI help</h3>
      <p>For this visit, send only preset questions about drafting, templates and printing to OpenRouter through its configured zero-retention route. Drafts and free-form requests stay out of the model.</p>
      <div className="chat-actions">
        <button className="button primary" type="button" onClick={() => { help.allow(); aries.askAgain(chat, topic); }}>Allow generic help</button>
        <button className="button ghost" type="button" onClick={() => setDismissed(true)}>Keep on device</button>
      </div>
    </section>}
  </>;
}

/** Shown wherever a message can go to the design service. */
export const DesignNotice = () => <p className="fine-print">Your description, business category and logo colors go to an AI provider. We request that it keeps no copy. Your name, clients and amounts stay in Vayad.</p>;
