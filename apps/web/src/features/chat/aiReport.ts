import type {components} from '../../schema';
import {ApiError, isObject, type Guard} from '../../lib/api';
import {personalRequest} from '../../lib/personalRecords';
import type {TemplateSpec} from '../design/spec';

type Report = components['schemas']['AiReport'];
/** Something AI made for this account, in words, so that the person who reads the report sees the same thing. */
export interface AiAnswer { feature: Report['feature']; words: string }

export const MAX_NOTE = 300;
const MAX_WORDS = 4000;
const isSaved: Guard<{saved: true}> = (value): value is {saved: true} => isObject(value) && value.saved === true;

/** A picture can't go with a report, so a design is told by its name, its colors and what was asked for. */
export const designInWords = ({name, layout, palette}: TemplateSpec, look: string): string =>
  `${name}\nAsked for: ${look}\nLayout: ${layout}\nColors: ${palette.primary}, ${palette.secondary}, ${palette.metal}, ${palette.paper}`;

export async function sendReport(owner: string, {feature, words}: AiAnswer, reason: Report['reason'], note: string): Promise<void> {
  const body: Report = {feature, reason, note, answer: [...words].slice(0, MAX_WORDS).join('')};
  await personalRequest(owner, '/api/v1/assistant/report', 'POST', isSaved, new AbortController().signal, body);
}

export function reportProblem(error: unknown): string {
  const status = error instanceof ApiError ? error.status : null;
  if (status === 429 && error instanceof ApiError) return error.message;
  return (status === 401 ? 'Sign in again to send your report.' : 'Your report wasn’t sent. Try again.') + ' You can also write to support@nasrinai.com.';
}
