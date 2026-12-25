import {Copy, Ellipsis} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {useToast} from '../../components/ui/Toast';
import {AnswerCard, type CardActions} from './AnswerCard';
import {AnswerText} from './AnswerText';
import {Consent, CONSENT_TITLE} from './Consent';
import {DesignReply} from './DesignReply';
import {MenuButton} from './MenuButton';
import type {Chat, Message} from './model';
import type {Aries} from './useAries';
import type {Chats} from './useChats';

type Answer = Exclude<Message, {kind: 'person'}>;
const isWritten = (message: Message) => (message.kind === 'text' && message.source === 'model') || (message.kind === 'designs' && message.set.source === 'openrouter');

/** Copies the words of an answer, with the wording of any terms in it. */
function useCopy() {
  const toast = useToast();
  return (message: Extract<Message, {kind: 'text'}>) => {
    const terms = message.card?.kind === 'terms' ? message.card.options.map(({title, text}) => `\n\n${title}\n${text}`).join('') : '';
    navigator.clipboard.writeText(message.text + terms).then(() => toast('Copied'), () => toast('Your browser didn’t allow copying. Select the text instead.', 'error'));
  };
}

export function ChatMessages({chat, chats, aries, backgrounds, actions}: {
  chat: Chat; chats: Chats; aries: Aries; backgrounds: boolean; actions: CardActions;
}) {
  const copy = useCopy();
  const working = aries.working(chat);
  const latest = chat.messages.at(-1)?.id;
  const firstWritten = chat.messages.find(isWritten)?.id;

  const words = (message: Extract<Message, {kind: 'text'}>) => <>
    {message.note && <p className="answer-note">{message.note}</p>}
    <AnswerText text={message.text}/>
    {message.nothingDone && <p className="answer-note">Aries can’t send, issue, pay or delete anything. Nothing was changed.</p>}
    {message.card && <AnswerCard card={message.card} latest={message.id === latest} busy={working !== null} actions={actions}/>}
    {message.source === 'device' && !message.card && message.id === latest && aries.consent.offered(chat) &&
      <button type="button" className="button secondary answer-page" onClick={() => aries.consent.open(chat)}>Ask Aries AI</button>}
    {message.source === 'model' && <MenuButton label="More for this answer" icon={Ellipsis} className="answer-menu"
      items={[{label: 'Copy', icon: Copy, act: () => copy(message)}]}/>}
  </>;

  const answer = (message: Answer) => {
    switch (message.kind) {
      case 'text': return words(message);
      case 'designs': return <DesignReply message={message} pictures={aries.pictures} backgrounds={backgrounds} onUnlock={actions.onUnlock} onSetup={actions.onSetup}
        onChoose={index => chats.edit(chat, {...message, index})}/>;
      case 'problem': return <>
        <p role={message.id === latest ? 'alert' : undefined}>{message.text}</p>
        {message.retry && message.id === latest && <button type="button" className="button secondary answer-page" disabled={working !== null}
          onClick={() => { if (message.retry === 'ask') aries.askAgain(chat); else if (message.retry) aries.design(chat, message.retry.look); }}>Try again</button>}
      </>;
    }
  };

  return <>
    {chat.messages.map(message => message.kind === 'person'
      ? <p key={message.id} className="chat-person">{message.text}</p>
      : <article key={message.id} className="chat-answer" aria-label="Aries">
        {answer(message)}
        {message.id === firstWritten && <p className="answer-note">Written by AI. Check it before you use it.</p>}
      </article>)}
    {working && <p className="chat-working" role="status"><AriesGlyph size={22}/>{working === 'designing' ? 'Creating designs…' : 'Thinking…'}</p>}
    {aries.consent.asking(chat) && <section className="answer-card" aria-label={CONSENT_TITLE}><h3>{CONSENT_TITLE}</h3>
      <Consent onAllow={() => aries.consent.allow(chat)} onLater={() => aries.consent.later(chat)}/></section>}
    {aries.unanswered(chat) && <div className="chat-answer"><p>This wasn’t answered yet.</p>
      <button type="button" className="button secondary answer-page" onClick={() => aries.askAgain(chat)}>Answer it now</button></div>}
  </>;
}
