import type {components} from '../../schema';
import {ApiError, isObject} from '../../lib/api';
import {personalRequest} from '../../lib/personalRecords';
import type {Proposal} from './proposal';

// A generic topic is the entire outbound question. Never forward a user's free-form text.
const help = [
  ['How do I make a draft?', 'Choose New invoice, add your client and line items, then review the totals.'],
  ['How do I preview a template?', 'Open Templates and select a design to preview it.'],
  ['How do I print a draft?', 'In the invoice preview, choose Save as PDF or print.'],
] as const;
export const helpTopic = (input: string) => help.find(([topic])=>topic.toLowerCase()===input.trim().toLowerCase());
type Reply = components['schemas']['AssistantReply'];
const isAnswer = (v:unknown):v is Reply => isObject(v) && v.source==='model' && isObject(v.proposal) &&
  v.proposal.kind==='answer' && typeof v.proposal.text==='string' && v.proposal.text.trim().length>0 &&
  v.proposal.text.length<=600;

/** Why the live assistant could not answer; the dialog then shows the on-device suggestion instead. */
export type LiveFailure = 'session' | 'limit' | 'unavailable';

export function failureOf(error: unknown): LiveFailure {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return 'session';
  if (error instanceof ApiError && error.status === 429) return 'limit';
  return 'unavailable';
}


export async function askAries(owner:string, question:string, currency:string, signal:AbortSignal):Promise<Extract<Proposal,{kind:'answer'}>> {
  const topic=helpTopic(question);
  if (!topic) throw new Error('Not a generic help question');
  const now=new Date();
  const today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const body:components['schemas']['AssistantRequest']={message:topic[0],currency,today};
  const {proposal}=await personalRequest(owner,'/api/v1/assistant/propose','POST',isAnswer,signal,body);
  if (proposal.kind!=='answer') throw new Error('Expected a help answer');
  return proposal;
}
