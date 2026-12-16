import {useEffect, useState} from 'react';
import {ArrowDown, ArrowUp, Volume2, VolumeX} from 'lucide-react';

const instructions = {
  use: 'Choose business or personal use, then tap Continue.',
  identity: 'Enter the name to print on invoices, then tap Continue.',
  contact: 'Add contact details or tap Continue to skip.',
  details: 'Add business details or tap Continue to skip.',
  payment: 'Payment details print on invoices. Tap Continue.',
  clients: 'Add names and tap Save clients, or tap Choose later.',
  design: 'Pick a favourite, then tap Use this design.',
  done: 'Setup complete. Tap Start invoicing.',
};

export type Step = keyof typeof instructions;
const deviceInstructions = {
  sender:'Enter your name for the invoice, then tap Continue.',
  currency:'Choose your usual currency and tap Continue.',
  terms:'Select when payment is due, then tap Finish setup.',
  ready:'Setup complete. Tap Start invoicing. After reviewing the draft, choose Download draft PDF.',
};

/** Read only fixed instructions. Names, addresses and payment fields never enter speech synthesis. */
export function StepGuide({step, index, count, needsChoice, clientsSaved, fallback}: {
  step:Step | keyof typeof deviceInstructions; index:number; count:number; needsChoice:boolean; clientsSaved:boolean; fallback:boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const canSpeak = typeof window.speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  const text = fallback ? 'Retry the designs or finish with the standard layout.'
    : step === 'use' && !needsChoice ? 'Tap Continue to add your details.'
    : step === 'clients' && clientsSaved ? 'Your contacts are saved. Tap Continue.'
    : {...instructions,...deviceInstructions}[step];
  const progress = (step === 'done' || step === 'ready') ? '' : 'Step ' + (index + 1) + ' of ' + count + '. ';
  useEffect(() => {
    if (!enabled || !canSpeak) return;
    const stop = () => { setEnabled(false); setFailed(true); };
    try {
      const speech = new SpeechSynthesisUtterance(progress + text);
      speech.lang = 'en-US';
      speech.rate = 0.95;
      speech.onerror = stop;
      window.speechSynthesis.speak(speech);
      return () => {
        speech.onerror = null;
        window.speechSynthesis.cancel();
      };
    } catch { stop(); }
  }, [enabled, canSpeak, progress, text]);
  const Pointer = needsChoice ? ArrowUp : ArrowDown;
  return <div className="step-guide">
    {canSpeak && <button className="icon-button" type="button" aria-pressed={enabled}
      aria-label={enabled ? 'Mute narration' : 'Read steps aloud'} onClick={() => { setFailed(false); setEnabled(!enabled); }}>
      {enabled ? <Volume2 size={19}/> : <VolumeX size={19}/>}
    </button>}
    <span aria-live="polite" aria-atomic="true"><span className="visually-hidden">{progress}</span>
      {failed && 'Voice unavailable. '}{text}</span>
    <Pointer aria-hidden="true" size={19}/>
  </div>;
}
