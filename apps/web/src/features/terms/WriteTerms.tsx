import {useEffect, useRef, useState} from 'react';
import {Segmented} from '../../components/ui/primitives';
import {Consent, CONSENT_TITLE, Working, WrittenByAi} from '../chat/AriesParts';
import {ReportAnswer} from '../chat/ReportAnswer';
import {TermsOptions} from './TermsOptions';
import type {TermsBrief} from './termsRequest';
import type {TermsWriter} from './useTermsWriter';

const DEPOSITS: ReadonlyArray<{value: TermsBrief['deposit']; label: string}> =
  [{value: 'none', label: 'Nothing'}, {value: 'quarter', label: '25%'}, {value: 'half', label: '50%'}, {value: 'full', label: 'All of it'}];
const SUBJECTS: ReadonlyArray<{value: TermsBrief['subjects'][number]; label: string}> = [{value: 'late_payment', label: 'Late payment'}, {value: 'changes', label: 'Changes'},
  {value: 'refunds', label: 'Refunds'}, {value: 'delivery', label: 'Delivery'}, {value: 'ownership', label: 'Who owns the work'}];
const TONES: ReadonlyArray<{value: TermsBrief['tone']; label: string}> = [{value: 'friendly', label: 'Friendly'}, {value: 'plain', label: 'Plain'}, {value: 'formal', label: 'Formal'}];

/** Three quick choices, then up to three texts written by AI. Nothing is sent before the person allowed AI. */
export function WriteTerms({owner, writer, value, onUse}: {owner: string; writer: TermsWriter; value: string; onUse: (text: string) => void}) {
  const {step, choices, setChoices} = writer;
  const [reporting, setReporting] = useState(false);
  const section = useRef<HTMLElement>(null);
  // Each step replaces the button that was pressed, so the focus moves to the new step.
  useEffect(() => { section.current?.focus({preventScroll: true}); }, [step.name]);
  const toggle = (subject: TermsBrief['subjects'][number]) => setChoices(all => ({...all,
    subjects: all.subjects.includes(subject) ? all.subjects.filter(one => one !== subject) : [...all.subjects, subject]}));
  const nothing = choices.deposit === 'none' && choices.subjects.length === 0;

  return <section className="write-terms" ref={section} tabIndex={-1} aria-label="Write mine with Aries">
    {step.name === 'choose' && <>
      <div className="field"><span className="field-label">How much is paid before you start?</span>
        <Segmented label="How much is paid before you start?" options={DEPOSITS} value={choices.deposit} onChange={deposit => setChoices({...choices, deposit})}/></div>
      <div className="field"><span className="field-label">What should it cover?</span>
        <div className="terms-subjects" role="group" aria-label="What should it cover?">{SUBJECTS.map(({value: subject, label}) =>
          <button type="button" key={subject} className="chip" aria-pressed={choices.subjects.includes(subject)} onClick={() => toggle(subject)}>{label}</button>)}</div></div>
      <div className="field"><span className="field-label">How should it sound?</span>
        <Segmented label="How should it sound?" options={TONES} value={choices.tone} onChange={tone => setChoices({...choices, tone})}/></div>
      {step.problem && <p className="field-error" role="alert">{step.problem} The ready-made wording still works.</p>}
      <button type="button" className="button primary block" disabled={nothing} onClick={writer.start}>Write my terms</button>
      {nothing && <p className="field-hint">Choose a deposit or something to cover.</p>}
    </>}
    {step.name === 'ask' && <><h3>{CONSENT_TITLE}</h3>
      <Consent onAllow={writer.allow} onLater={writer.toChoices}/></>}
    {step.name === 'write' && <div className="terms-working">
      <Working>Writing your terms…</Working>
      <button type="button" className="button secondary" onClick={writer.toChoices}>Stop</button>
    </div>}
    {step.name === 'pick' && <>
      <WrittenByAi/>
      <TermsOptions options={step.options} value={value} onUse={onUse}/>
      <p className="answer-note">General wording, not legal advice. You can edit it after you add it.</p>
      <button type="button" className="link-button" onClick={() => setReporting(true)}>Report this wording</button>
      {reporting && <ReportAnswer owner={owner} onClose={() => setReporting(false)}
        answer={{feature: 'terms', words: step.options.map(({title, text}) => `${title}\n${text}`).join('\n\n')}}/>}
    </>}
  </section>;
}
