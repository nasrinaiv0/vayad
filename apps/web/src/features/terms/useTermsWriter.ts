import {useEffect, useRef, useState} from 'react';
import {isAbort} from '../../lib/api';
import {usePreferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';
import {useAiConsent} from '../chat/consent';
import {failureOf} from '../chat/liveAssistant';
import type {TermsText} from './terms';
import {writeTerms, type TermsBrief} from './termsRequest';

export type TermsChoices = Pick<TermsBrief, 'deposit' | 'subjects' | 'tone'>;
type Step = {name: 'choose'; problem?: string} | {name: 'ask'} | {name: 'write'} | {name: 'pick'; options: readonly TermsText[]};
const FIRST: TermsChoices = {deposit: 'half', subjects: ['late_payment', 'changes'], tone: 'friendly'};

/** Three quick choices, one question about AI if it was never answered, and the texts that come back. */
export function useTermsWriter(owner: string | null) {
  const {state} = useProfile();
  const [prefs] = usePreferences();
  const [allowed, setAllowed] = useAiConsent(owner);
  const [choices, setChoices] = useState(FIRST);
  const [step, setStep] = useState<Step>({name: 'choose'});
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function write() {
    if (!owner) return;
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
  const toChoices = () => { request.current?.abort(); setStep({name: 'choose'}); };
  return {step, choices, setChoices, toChoices, nothing: choices.deposit === 'none' && choices.subjects.length === 0,
    start: () => { if (allowed) void write(); else setStep({name: 'ask'}); },
    allow: () => { setAllowed(true); void write(); }};
}
export type TermsWriter = ReturnType<typeof useTermsWriter>;
