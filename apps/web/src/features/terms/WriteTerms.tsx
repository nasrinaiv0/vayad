import {useEffect, useRef, useState} from 'react';
import {BackButton} from '../../components/ui/PageBar';
import {Segmented} from '../../components/ui/primitives';
import {isAbort} from '../../lib/api';
import {usePreferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';
import {Consent, CONSENT_TITLE, Working, WrittenByAi} from '../chat/AriesParts';
import {useAiConsent} from '../chat/consent';
import {failureOf} from '../chat/liveAssistant';
import {ReportAnswer} from '../chat/ReportAnswer';
import type {TermsText} from './terms';
import {TermsOptions} from './TermsOptions';
import {writeTerms, type TermsBrief} from './termsRequest';

const DEPOSITS: ReadonlyArray<{value: TermsBrief['deposit']; label: string}> =
  [{value: 'none', label: 'Nothing'}, {value: 'quarter', label: '25%'}, {value: 'half', label: '50%'}, {value: 'full', label: 'All of it'}];
const SUBJECTS: ReadonlyArray<{value: TermsBrief['subjects'][number]; label: string}> = [{value: 'late_payment', label: 'Late payment'}, {value: 'changes', label: 'Changes'},
  {value: 'refunds', label: 'Refunds'}, {value: 'delivery', label: 'Delivery'}, {value: 'ownership', label: 'Who owns the work'}];
const TONES: ReadonlyArray<{value: TermsBrief['tone']; label: string}> = [{value: 'friendly', label: 'Friendly'}, {value: 'plain', label: 'Plain'}, {value: 'formal', label: 'Formal'}];

type Choices = Pick<TermsBrief, 'deposit' | 'subjects' | 'tone'>;
type Step = {name: 'choose'; problem?: string} | {name: 'ask'} | {name: 'write'} | {name: 'pick'; options: readonly TermsText[]};

/** Three quick choices, then up to three texts written by AI. Nothing is sent before the person allowed AI. */
export function WriteTerms({owner, value, onUse, onBack}: {owner: string; value: string; onUse: (text: string) => void; onBack: () => void}) {
  const {state} = useProfile();
  const [prefs] = usePreferences();
  const [allowed, setAllowed] = useAiConsent(owner);
  const [choices, setChoices] = useState<Choices>({deposit: 'half', subjects: ['late_payment', 'changes'], tone: 'friendly'});
  const [step, setStep] = useState<Step>({name: 'choose'});
  const [reporting, setReporting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const section = useRef<HTMLElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  // Each step replaces the button that was pressed, so the focus moves to the new step.
  useEffect(() => { section.current?.focus({preventScroll: true}); }, [step.name]);

  async function write() {
    const controller = new AbortController();
    request.current = controller;
    setStep({name: 'write'});
    const business = state.status === 'ready' && state.profile ? state.profile.category : 'other';
    try {
      const options = await writeTerms(owner, {business, country: prefs.country, ...choices}, controller.signal);
      if (!controller.signal.aborted) setStep({name: 'pick', options});
    } catch (error) {
      if (!controller.signal.aborted && !isAbort(error)) setStep({name: 'choose', problem: failureOf(error)});
    }
  }
  const stop = () => { request.current?.abort(); setStep({name: 'choose'}); };
  const back = step.name === 'choose' ? onBack : stop;
  const toggle = (subject: TermsBrief['subjects'][number]) => setChoices(all => ({...all,
    subjects: all.subjects.includes(subject) ? all.subjects.filter(one => one !== subject) : [...all.subjects, subject]}));
  const nothing = choices.deposit === 'none' && choices.subjects.length === 0;

  return <section className="write-terms" ref={section} tabIndex={-1} aria-label="Write mine with Aries">
    <BackButton onClick={back}/>
    {step.name === 'choose' && <>
      <div className="field"><span className="field-label">How much is paid before you start?</span>
        <Segmented label="How much is paid before you start?" options={DEPOSITS} value={choices.deposit} onChange={deposit => setChoices({...choices, deposit})}/></div>
      <div className="field"><span className="field-label">What should it cover?</span>
        <div className="terms-subjects" role="group" aria-label="What should it cover?">{SUBJECTS.map(({value: subject, label}) =>
          <button type="button" key={subject} className="chip" aria-pressed={choices.subjects.includes(subject)} onClick={() => toggle(subject)}>{label}</button>)}</div></div>
      <div className="field"><span className="field-label">How should it sound?</span>
        <Segmented label="How should it sound?" options={TONES} value={choices.tone} onChange={tone => setChoices({...choices, tone})}/></div>
      {step.problem && <p className="field-error" role="alert">{step.problem} The ready-made wording still works.</p>}
      <button type="button" className="button primary block" disabled={nothing} onClick={() => { if (allowed) void write(); else setStep({name: 'ask'}); }}>Write my terms</button>
      {nothing && <p className="field-hint">Choose a deposit or something to cover.</p>}
    </>}
    {step.name === 'ask' && <><h3>{CONSENT_TITLE}</h3>
      <Consent onAllow={() => { setAllowed(true); void write(); }} onLater={() => setStep({name: 'choose'})}/></>}
    {step.name === 'write' && <div className="terms-working">
      <Working>Writing your terms…</Working>
      <button type="button" className="button secondary" onClick={stop}>Stop</button>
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
