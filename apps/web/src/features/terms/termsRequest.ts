import type {components} from '../../schema';
import {isObject, type Guard} from '../../lib/api';
import {personalRequest} from '../../lib/personalRecords';
import {isTermsText, type TermsText} from './terms';

export type TermsBrief = components['schemas']['TermsBrief'];
type Answer = components['schemas']['TermsAnswer'];

const isAnswer: Guard<Answer> = (value): value is Answer => isObject(value) && value.source === 'model'
  && Array.isArray(value.options) && value.options.length > 0 && value.options.length <= 3 && value.options.every(isTermsText);

/** Asks Aries AI for wording. The brief holds choices only: no name, client, amount or free text. */
export async function writeTerms(owner: string, brief: TermsBrief, signal: AbortSignal): Promise<readonly TermsText[]> {
  return (await personalRequest(owner, '/api/v1/assistant/terms', 'POST', isAnswer, signal, brief)).options;
}
