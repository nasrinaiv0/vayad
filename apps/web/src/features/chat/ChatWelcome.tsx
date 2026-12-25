import {FileText, MessageCircle, Palette, ScrollText, BellRing} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import {START} from './deviceAnswers';

const LOOKS = [
  ['Botanical', 'Sage green leaves with fine gold lines'],
  ['Art deco', 'Art deco, black and brass with fan shapes'],
  ['Watercolor', 'Soft blue watercolor wash, light and airy'],
  ['Studio grid', 'Clean geometric grid for a design studio'],
] as const;

/** What an empty chat shows: one question and the ways to begin that this account can use. */
export function ChatWelcome({design, ai, onDesign, onTerms, onAsk}: {
  design: boolean; ai: boolean; onDesign: (() => void) | null; onTerms: () => void; onAsk: (text: string) => void;
}) {
  const start = (label: string, icon: IconType, act: () => void) => <li key={label}>
    <button type="button" onClick={act}><Icon as={icon} size={20}/>{label}</button></li>;
  return <div className="chat-welcome">
    <span className="chat-fox" aria-hidden="true"><img src="/fox/welcome.webp" alt="" width={112} height={112} decoding="async"/></span>
    <h2>{design ? 'Describe your invoice' : 'What are you working on?'}</h2>
    {design ? <>
      <p>Tell me the colors, mood or pattern. I’ll draw three templates you can change by chatting.</p>
      <div className="chat-ideas" role="group" aria-label="Ideas">
        {LOOKS.map(([label, text]) => <button type="button" key={label} className="chip" onClick={() => onAsk(text)}>{label}</button>)}
      </div>
    </> : <ul className="chat-starts" aria-label="Ways to start">
      {start(START.invoice, FileText, () => onAsk(START.invoice))}
      {start('Write terms and policies', ScrollText, onTerms)}
      {onDesign && start('Design a template', Palette, onDesign)}
      {start(START.reminders, BellRing, () => onAsk(START.reminders))}
      {ai && start(START.brainstorm, MessageCircle, () => onAsk(START.brainstorm))}
    </ul>}
    <p className="fine-print">Aries is an AI assistant, not a person. It can make mistakes.</p>
  </div>;
}
