import type {ReactNode} from 'react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import './aries.css';

/** Says that Aries is busy, and with what. */
export const Working = ({children}: {children: ReactNode}) => <p className="aries-working" role="status"><AriesGlyph size={22}/>{children}</p>;

export const WrittenByAi = () => <p className="answer-note">Written by AI. Check it before you use it.</p>;

export const CONSENT_TITLE = 'Let Aries AI answer?';

/** The one question before anything goes to the AI provider: what is sent, who gets it and what stays. Chat and terms share it. */
export function Consent({onAllow, onLater}: {onAllow: () => void; onLater: () => void}) {
  return <div className="consent">
    <dl>
      <div><dt>What is sent</dt><dd>What you write to Aries in a chat, with your currency and today’s date. For terms, your kind of business, your country and your choices.</dd></div>
      <div><dt>Who gets it</dt><dd>OpenRouter, which passes it to an AI provider. We ask for routing that keeps no copy.</dd></div>
      <div><dt>What is never added</dt><dd>Your clients, saved invoices, bank details, logo and account. Leave passwords and card or bank numbers out of a chat.</dd></div>
    </dl>
    <div className="button-row stretch">
      <button type="button" className="button primary" onClick={onAllow}>Allow</button>
      <button type="button" className="button secondary" onClick={onLater}>Not now</button>
    </div>
    <p className="fine-print">Your choice stays on this device until you sign out. You can turn it off in Aries’ menu or in Settings.</p>
  </div>;
}
