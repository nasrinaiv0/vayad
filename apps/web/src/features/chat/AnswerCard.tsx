import type {ReactNode} from 'react';
import {TermsOptions} from '../terms/TermsOptions';
import type {AnswerCard as Card, ReminderStep} from './cards';
import {DraftSummary} from './DraftSummary';
import {NAVIGATE_LABEL, type DraftProposal, type NavigateTarget} from './proposal';

export interface ChatActions {
  onDraft: (proposal: DraftProposal) => void; onNavigate: (target: NavigateTarget) => void; onUnlock: () => void; onSetup: () => void;
}
export interface CardActions extends ChatActions { onTerms: (text: string) => void; onDesign: (look: string) => void }

const days = (count: number) => count === 1 ? '1 day' : count + ' days';
const stepText = ({when, days: count}: ReminderStep) => when === 'on' ? 'On the due date' : `${days(count)} ${when} the due date`;

/** What an answer suggests, with one button. Nothing happens before the person presses it. */
export function AnswerCard({card, latest, busy, actions}: {
  card: Card; busy: boolean; actions: CardActions;
  /** Only the newest card has the main button, so one thing at a time stands out. */
  latest: boolean;
}) {
  const tone = latest ? 'primary' : 'secondary';
  const frame = (title: string, body: ReactNode, button: string, act: () => void, note?: ReactNode) => <section className="answer-card" aria-label={title}>
    <h3>{title}</h3>{body}
    <button type="button" className={`button ${tone}`} disabled={busy} onClick={act}>{button}</button>{note}
  </section>;

  switch (card.kind) {
    case 'draft': return frame('Invoice draft', <DraftSummary proposal={card.proposal} currency={card.currency}/>, 'Use this draft', () => actions.onDraft(card.proposal));
    case 'terms': return <>
      <TermsOptions options={card.options} onUse={actions.onTerms}/>
      <p className="fine-print">General wording, not legal advice. It goes on your open invoice, where you can edit it.</p>
    </>;
    case 'design': return frame('Invoice design', <p>{card.look}</p>, 'See designs', () => actions.onDesign(card.look), <DesignNotice/>);
    case 'reminders': return frame('Reminder plan', <ul className="answer-steps">{card.steps.map(step => <li key={step.when + step.days}>{stepText(step)}</li>)}</ul>,
      'Open Automation', () => actions.onNavigate('automation'), <p className="fine-print">Nothing is scheduled from this chat.</p>);
    case 'page': return <button type="button" className="button secondary answer-page" onClick={() => actions.onNavigate(card.page)}>{NAVIGATE_LABEL[card.page]}</button>;
  }
}

/** Shown wherever a message can go to the design service. */
export const DesignNotice = () => <p className="fine-print">Your description, business category and logo colors go to an AI provider. We ask it to keep no copy. Your name, clients and amounts stay in Vayad.</p>;
