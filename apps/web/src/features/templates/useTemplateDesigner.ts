import {useCallback, useEffect, useRef, useState} from 'react';
import {isAbort, isInt, isObject, type Guard} from '../../lib/api';
import {usePlanRequest} from '../../lib/planRequest';
import type {BusinessProfile} from '../../lib/profile';
import {isBackground} from '../design/background';
import {isDesignSet, type DesignBrief, type DesignSet, type TemplateSpec} from '../design/spec';
import type {components} from '../../schema';

export const MAX_DESCRIPTION = 240;
/** The service enforces this. It is shown before the first picture, when the exact count isn't known yet. */
export const MONTHLY_BACKGROUNDS = 10;
/** The service applies the same rule. Checking here explains it before anything is sent. */
const PRIVATE_TEXT = /@|:\/\/|\bwww\.|(?:\d[\s().-]?){7,}/i;

export const describeProblem = (text: string): string | null => PRIVATE_TEXT.test(text)
  ? 'Describe the look only. Leave out email addresses, links and long numbers.' : null;

export type Templates = {status: 'idle'} | {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; set: DesignSet; description: string};
export type Background = {status: 'none'} | {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; image: string};

type BackgroundReply = components['schemas']['BackgroundImage'];
const isBackgroundReply: Guard<BackgroundReply> = (v): v is BackgroundReply => isObject(v) && isBackground(v.image)
  && (v.remaining === undefined || v.remaining === null || isInt(v.remaining));
const NONE: Background = {status: 'none'};
const messageOf = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;

/** Owns the two AI requests. A newer request, or closing the designer, cancels the older one. */
export function useTemplateDesigner(profile: BusinessProfile | null) {
  const request = usePlanRequest();
  const [templates, setTemplates] = useState<Templates>({status: 'idle'});
  const [index, setIndex] = useState(0);
  // One background per template: each picture is lightened for that template's own colours.
  const [backgrounds, setBackgrounds] = useState<Readonly<Record<number, Background>>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const begin = useCallback(() => {
    running.current?.abort();
    running.current = new AbortController();
    return running.current.signal;
  }, []);

  const category = profile?.category ?? 'other';
  const design: TemplateSpec | null = templates.status === 'ready' ? templates.set.designs[index] ?? null : null;
  const background = backgrounds[index] ?? NONE;

  async function create(description: string) {
    const signal = begin();
    setTemplates({status: 'loading'});
    setBackgrounds({});
    setIndex(0);
    const brief: DesignBrief = {use: profile?.use ?? 'business', category, style: 'classic',
      palette_hint: profile?.brandColours ?? [], count: 3, description, use_ai: true};
    try {
      const set = await request('/api/v1/designs/generate', isDesignSet, signal, brief);
      if (!signal.aborted) setTemplates({status: 'ready', set, description});
    } catch (error) {
      if (!signal.aborted && !isAbort(error)) setTemplates({status: 'error', message: messageOf(error, 'Designs are unavailable. Try again.')});
    }
  }

  async function addBackground() {
    if (!design || templates.status !== 'ready') return;
    const at = index;
    const before = background;
    const signal = begin();
    const put = (next: Background) => setBackgrounds(all => ({...all, [at]: next}));
    put({status: 'loading'});
    // Switching templates cancels the request; the earlier picture, if any, stays.
    signal.addEventListener('abort', () => put(before.status === 'ready' ? before : NONE), {once: true});
    try {
      const reply = await request('/api/v1/designs/background', isBackgroundReply, signal,
        {category, description: templates.description, palette: design.palette});
      setRemaining(reply.remaining ?? null);
      if (!signal.aborted) put({status: 'ready', image: reply.image});
    } catch (error) {
      if (!signal.aborted && !isAbort(error)) put({status: 'error', message: messageOf(error, 'The background could not be made. Try again.')});
    }
  }

  function choose(next: number) {
    if (next === index) return;
    if (background.status === 'loading') begin();
    setIndex(next);
  }
  const removeBackground = () => setBackgrounds(all => ({...all, [index]: NONE}));

  return {templates, index, design, background, remaining, create, choose, addBackground, removeBackground};
}
