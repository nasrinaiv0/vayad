import {useState} from 'react';
import {isAbort} from '../../lib/api';
import {usePlanRequest} from '../../lib/planRequest';
import type {BusinessProfile} from '../../lib/profile';
import type {TemplateSpec} from '../design/spec';
import {designBrief, isBackgroundReply, messageOf, NO_BACKGROUND, type Background} from './designRequests';
import type {Runs} from './useRuns';

const keyOf = (message: string, index: number) => `${message}:${index}`;

/** AI page backgrounds. Pictures are large, so they last for this visit and are not stored with the chat. */
export function usePictures(profile: BusinessProfile | null, {run}: Runs) {
  const request = usePlanRequest();
  const [pictures, setPictures] = useState<Readonly<Record<string, Background>>>({});
  const [remaining, setRemaining] = useState<number | null>(null);

  return {
    remaining,
    /** One picture per template: each is lightened for that template's own colours. Every request counts, so each waits for its button. */
    paint: (message: string, index: number, spec: TemplateSpec, look: string) => run(keyOf(message, index), 'designing', async signal => {
      const put = (next: Background) => setPictures(all => ({...all, [keyOf(message, index)]: next}));
      put({status: 'loading'});
      try {
        const reply = await request('/api/v1/designs/background', isBackgroundReply, signal,
          {category: designBrief(look, profile).category, description: look, palette: spec.palette});
        if (signal.aborted) return;
        setRemaining(reply.remaining ?? null);
        put({status: 'ready', image: reply.image});
      } catch (error) {
        if (!signal.aborted && !isAbort(error)) put({status: 'error', message: messageOf(error, 'The background could not be made. Try again.')});
      }
    }),
    picture: (message: string, index: number): Background => pictures[keyOf(message, index)] ?? NO_BACKGROUND,
    erase: (message: string, index: number) => setPictures(({[keyOf(message, index)]: _gone, ...rest}) => rest),
  };
}
export type Pictures = ReturnType<typeof usePictures>;
