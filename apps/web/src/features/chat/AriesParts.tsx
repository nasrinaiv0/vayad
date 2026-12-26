import type {ReactNode} from 'react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import type {AiUse} from '../../lib/chatStore';
import './aries.css';

/** Says that Aries is busy, and with what. */
export const Working = ({children}: {children: ReactNode}) => <p className="aries-working" role="status"><AriesGlyph size={22}/>{children}</p>;

export const WrittenByAi = () => <p className="answer-note">Written by AI. Check it before you use it.</p>;

interface Question { title: string; facts: ReadonlyArray<readonly [name: string, words: string]>; footer: string }
const PROVIDER = ['Who gets it', 'OpenRouter, which passes it to an AI provider. We ask for routing that keeps no copy.'] as const;
/** What the person is asked before the first message, and before the first design. The iPhone app asks in the same words. */
export const AI_QUESTIONS: Readonly<Record<AiUse, Question>> = {
  answers: {
    title: 'Let Aries AI answer?',
    facts: [['What is sent', 'What you write to Aries in a chat, with your currency and today’s date. For terms, your kind of business, your country and your choices.'], PROVIDER,
      ['What is never added', 'Your clients, saved invoices, bank details, logo and account. Leave passwords and card or bank numbers out of a chat.']],
    footer: 'Your choice stays on this device until you sign out. You can turn it off in Aries’ menu or in Settings.',
  },
  designs: {
    title: 'Let AI make the design?',
    facts: [['What is sent', 'The look you describe, your kind of business and the main colors of your logo or design.'], PROVIDER,
      ['What is never added', 'Your name, your logo itself, clients, invoices and amounts. Leave names and addresses out of a description.']],
    footer: 'Your choice stays on this device until you sign out. You can turn it off in Settings.',
  },
};

/** The question before anything goes to the AI provider: what is sent, who gets it and what stays. */
export function Consent({use = 'answers', onAllow, onLater}: {use?: AiUse; onAllow: () => void; onLater: () => void}) {
  const {facts, footer} = AI_QUESTIONS[use];
  return <div className="consent">
    <dl>{facts.map(([name, words]) => <div key={name}><dt>{name}</dt><dd>{words}</dd></div>)}</dl>
    <div className="button-row stretch">
      <button type="button" className="button primary" onClick={onAllow}>Allow</button>
      <button type="button" className="button secondary" onClick={onLater}>Not now</button>
    </div>
    <p className="fine-print">{footer}</p>
  </div>;
}
