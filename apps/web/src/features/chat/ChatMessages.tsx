import {useState} from 'react';
import {Copy, Ellipsis, Flag} from 'lucide-react';
import {useToast} from '../../components/ui/Toast';
import {AnswerCard, type CardActions} from './AnswerCard';
import {AnswerText} from './AnswerText';
import {Consent, CONSENT_TITLE, Working, WrittenByAi} from './AriesParts';
import {DesignReply} from './DesignReply';
import {MenuButton} from '../../components/ui/MenuButton';
import type {Chat, Message} from './model';
import {ReportAnswer} from './ReportAnswer';
import type {AiAnswer} from './aiReport';
import type {Aries} from './useAries';
import type {Chats} from './useChats';

type Answer = Exclude<Message, {kind: 'person'}>;
const isWritten = (message: Message) => (message.kind === 'text' && message.source === 'model') || (message.kind === 'designs' && message.set.source === 'openrouter');

/** The words of an answer, with the wording of any terms in it. */
const wordsOf = ({text, card}: Extract<Message, {kind: 'text'}>) =>
  text + (card?.kind === 'terms' ? card.options.map(option => `\n\n${option.title}\n${option.text}`).join('') : '');

function useCopy() {
  const toast = useToast();
  return (words: string) => {
    navigator.clipboard.writeText(words).then(() => toast('Copied'), () => toast('Your browser didn’t allow copying. Select the text instead.', 'error'));
  };
}

export function ChatMessages({account, chat, chats, aries, backgrounds, actions}: {
  /** Signed-in account, which can report what AI wrote. */
  account: string | null;
  chat: Chat; chats: Chats; aries: Aries; backgrounds: boolean; actions: CardActions;
}) {
  const copy = useCopy();
  const [reported, setReported] = useState<AiAnswer | null>(null);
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
    {message.source === 'model' && <div className="answer-more"><MenuButton label="More for this answer" icon={Ellipsis} className="answer-menu"
      items={[{label: 'Copy', icon: Copy, act: () => copy(wordsOf(message))},
        ...(account ? [{label: 'Report this', icon: Flag, act: () => setReported({feature: 'chat', words: wordsOf(message)})}] : [])]}/></div>}
  </>;

  const answer = (message: Answer) => {
    switch (message.kind) {
      case 'text': return words(message);
      case 'designs': return <DesignReply message={message} pictures={aries.pictures} backgrounds={backgrounds} onUnlock={actions.onUnlock} onSetup={actions.onSetup}
        onReport={account ? setReported : null} onChoose={index => chats.edit(chat, {...message, index})}/>;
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
        {message.id === firstWritten && <WrittenByAi/>}
      </article>)}
    {working && <Working>{working === 'designing' ? 'Creating designs…' : 'Thinking…'}</Working>}
    {aries.consent.asking(chat) && <section className="answer-card" aria-label={CONSENT_TITLE}><h3>{CONSENT_TITLE}</h3>
      <Consent onAllow={() => aries.consent.allow(chat)} onLater={() => aries.consent.later(chat)}/></section>}
    {aries.unanswered(chat) && <div className="chat-answer"><p>This wasn’t answered yet.</p>
      <button type="button" className="button secondary answer-page" onClick={() => aries.askAgain(chat)}>Answer it now</button></div>}
    {account && reported && <ReportAnswer owner={account} answer={reported} onClose={() => setReported(null)}/>}
  </>;
}
