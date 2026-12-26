import {useEffect, useState} from 'react';
import {ArrowDown, ArrowUp, Volume2, VolumeX} from 'lucide-react';

const instructions = {
  use: 'Choose business or personal use, then tap Continue.',
  identity: 'Use the name clients will see.',
  contact: 'Add contact details or tap Continue to skip.',
  payment: 'Add payment details and terms, or tap Continue.',
  design: 'Pick a favourite, then tap Use this design.',
  done: 'Setup complete. Tap Start invoicing.',
};
/** For someone who opened the setup again to change their details. */
const saved = 'Your details are saved. Tap Done.';

export type Step = keyof typeof instructions;
const deviceInstructions = {
  sender:'Enter your name for the invoice, then tap Continue.',
  invoice:'Choose your currency and when payment is due, then tap Finish setup.',
  ready:'Setup complete. Tap Start invoicing. Add a client and items, then check your invoice.',
};

/** Read only fixed instructions. Names, addresses and payment fields never enter speech synthesis. */
export function StepGuide({step, index, count, needsChoice, fallback}: {
  step:Step | 'saved' | keyof typeof deviceInstructions; index:number; count:number; needsChoice:boolean; fallback:boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  const canSpeak = typeof window.speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  const text = fallback ? 'Retry the designs or finish with the standard layout.'
    : step === 'use' && !needsChoice ? 'Tap Continue to add your details.'
    : {...instructions,...deviceInstructions,saved}[step];
  const progress = (step === 'done' || step === 'ready' || step === 'saved') ? '' : 'Step ' + (index + 1) + ' of ' + count + '. ';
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
