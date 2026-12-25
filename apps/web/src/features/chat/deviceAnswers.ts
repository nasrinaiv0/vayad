import type {DraftCurrency} from '../../lib/draft';
import {TERMS} from '../terms/terms';
import type {AnswerCard} from './cards';
import {parseRequest, type DraftProposal} from './proposal';

/** `clear` means this device understood the message, so nothing has to be sent for it. */
export interface DeviceAnswer { text: string; card?: AnswerCard; clear: boolean }

/** The ways to begin. Each is answered here at once, so a first tap never waits and never sends anything. */
export const START = {invoice: 'Write an invoice', reminders: 'Plan reminders', brainstorm: 'Brainstorm with me'} as const;

const USUAL_REMINDERS: AnswerCard = {kind: 'reminders', steps: [{when: 'before', days: 3}, {when: 'on', days: 0}, {when: 'after', days: 7}]};
const ANSWERS: ReadonlyArray<readonly [question: string, answer: Omit<DeviceAnswer, 'clear'>]> = [
  [START.invoice, {text: 'Tell me who it’s for, what you did and the price. For example: Invoice for Horizon Studio, 3 hours x 1500.'}],
  [START.reminders, {text: 'Most clients pay after a friendly nudge. This plan is a good start, and you can change every step.', card: USUAL_REMINDERS}],
  [START.brainstorm, {text: 'What do you want to think through? It could be a price, a difficult client, a new service or your next step.'}],
  ['How do I make a draft?', {text: 'Choose New invoice, add your client and line items, then review the totals.'}],
  ['How do I preview a template?', {text: 'Open Templates and select a design to preview it.', card: {kind: 'page', page: 'templates'}}],
  ['How do I print a draft?', {text: 'In the invoice preview, choose Save as PDF or print.'}],
];
const KNOWN = new Map(ANSWERS.map(([question, answer]) => [question.toLowerCase(), answer]));

const PRICES = /\d[\d,]*(?:\.\d+)?/g;
/** "3 hours x 1500" is one line with one price. Two jobs or a question need more understanding than this device has. */
const isPlainDraft = (text: string, {unitPrice}: DraftProposal) => Number(unitPrice) > 0 && !text.includes('?') && (text.match(PRICES) ?? []).length <= 2;
const WANTS_TERMS = /\b(?:terms|polic(?:y|ies)|refunds?|cancell?ations?|late fees?|deposits?)\b/i;
const WANTS_REMINDERS = /\b(?:remind(?:ers?)?|follow[- ]?ups?|chase)\b/i;
const WANTS_PAGE = /^\s*(?:please\s+)?(?:show|open|find|go to|take me to|where (?:is|are)|see|browse)\b/i;

/** What Aries can do without the AI service: read a simple invoice, offer ready-made wording, and open pages. */
export function answerHere(text: string, {currency, knownClients}: {currency: DraftCurrency; knownClients: readonly string[]}): DeviceAnswer {
  const known = KNOWN.get(text.trim().toLowerCase());
  if (known) return {...known, clear: true};
  const parsed = parseRequest(text, knownClients);
  if (parsed.kind === 'draft') return {text: 'Here is a draft for you to check.', card: {kind: 'draft', proposal: parsed, currency}, clear: isPlainDraft(text, parsed)};
  if (WANTS_TERMS.test(text)) return {text: 'Here is some ready-made wording. You can edit it after you add it.', card: {kind: 'terms', options: TERMS.slice(0, 3).map(({title, text: body}) => ({title, text: body}))}, clear: false};
  if (WANTS_REMINDERS.test(text) && !WANTS_PAGE.test(text)) return {text: 'These are common times to remind a client.', card: USUAL_REMINDERS, clear: false};
  if (parsed.kind === 'navigate') return {text: 'I can take you there.', card: {kind: 'page', page: parsed.target}, clear: WANTS_PAGE.test(text)};
  return {text: 'On this device I can draft an invoice from one sentence, offer ready-made terms and open pages.', clear: false};
}
