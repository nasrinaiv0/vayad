import {isInt, isObject, type Guard} from '../../lib/api';
import {emptyProfile, type BusinessProfile} from '../../lib/profile';
import {isBackground} from '../design/background';
import type {DesignBrief} from '../design/spec';
import type {components} from '../../schema';

/** The service enforces this. It is shown before the first picture, when the exact count isn't known yet. */
export const MONTHLY_BACKGROUNDS = 10;
/** The service applies the same rule. Checking here explains it before anything is sent. */
const PRIVATE_TEXT = /@|:\/\/|\bwww\.|(?:\d[\s().-]?){7,}/i;

export const describeProblem = (text: string): string | null => PRIVATE_TEXT.test(text)
  ? 'Describe the look only. Leave out email addresses, links and long numbers.' : null;

/** Only the look, the kind of business and its colours. Never a name, a client or an amount. */
export function designBrief(description: string, profile: BusinessProfile | null): DesignBrief {
  const {use, category, brandColours} = profile ?? {...emptyProfile('business'), category: 'other' as const};
  return {use, category, style: 'classic', palette_hint: brandColours, count: 3, description, use_ai: true};
}

export type Background = {status: 'none'} | {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; image: string};
export const NO_BACKGROUND: Background = {status: 'none'};

type BackgroundReply = components['schemas']['BackgroundImage'];
export const isBackgroundReply: Guard<BackgroundReply> = (v): v is BackgroundReply => isObject(v) && isBackground(v.image)
  && (v.remaining === undefined || v.remaining === null || isInt(v.remaining));

export const messageOf = (error: unknown, fallback: string): string => error instanceof Error && error.message ? error.message : fallback;
