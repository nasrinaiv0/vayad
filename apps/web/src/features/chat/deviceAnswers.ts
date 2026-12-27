import type {DraftCurrency} from '../../lib/draft';
import {readyTerms} from '../terms/terms';
import type {AnswerCard} from './cards';
import {parseRequest, WHICH_CURRENCY, type DraftProposal} from './proposal';

/** `clear` means this device understood the message, so nothing has to be sent for it. */
export interface DeviceAnswer { text: string; card?: AnswerCard; clear: boolean }

/** The ways to begin. Each is answered here at once, so a first tap never waits and never sends anything. */
export const START = {invoice: 'Write an invoice', reminders: 'Plan reminders', brainstorm: 'Brainstorm with me'} as const;

const USUAL_REMINDERS: AnswerCard = {kind: 'reminders', steps: [{when: 'before', days: 3}, {when: 'on', days: 0}, {when: 'after', days: 7}]};
const TELL_ME = 'Tell me who it’s for, what you did and the price. For example: Invoice for Dirk, 3 hours x 1500.';
const ANSWERS: ReadonlyArray<readonly [question: string, answer: Omit<DeviceAnswer, 'clear'>]> = [
  [START.invoice, {text: TELL_ME}],
  [START.reminders, {text: 'Most clients pay after a friendly nudge. This plan is a good start, and you can change every step.', card: USUAL_REMINDERS}],
  [START.brainstorm, {text: 'What do you want to think through? It could be a price, a difficult client, a new service or your next step.'}],
  ['How do I make an invoice?', {text: 'Choose New invoice, add your client and your items, then choose Review.'}],
  ['How do I preview a template?', {text: 'Open Templates and select a design to preview it.', card: {kind: 'page', page: 'templates'}}],
  ['How do I print an invoice?', {text: 'Open the invoice and choose Review. Print is in the menu at the top.'}],
];
const asked = (text: string) => text.trim().toLowerCase().replace(/[\s?.!]+$/, '');
const KNOWN = new Map(ANSWERS.map(([question, answer]) => [asked(question), answer]));

/** "3 hours x 1500" is one line with one price. Two jobs or a question need more understanding than this device has. */
const isPlainDraft = (text: string, {unitPrice, asks = []}: DraftProposal) => Number(unitPrice) > 0 && !text.includes('?') && asks.every(ask => ask === WHICH_CURRENCY);
const isEmptyDraft = ({client, unitPrice, asks = []}: DraftProposal) => !client && Number(unitPrice) === 0 && !asks.length;
/** "Create an invoice" and nothing else. A longer message says more than these rules can read. */
const ONLY_INVOICE = /^(?:(?:please|can you|create|make|write|start|prepare|draft|me|an?|new) )*invoice$/;
const WANTS_TERMS = /\b(?:terms|polic(?:y|ies)|refunds?|cancell?ations?|late fees?|deposits?)\b/i;
const WANTS_REMINDERS = /\b(?:remind(?:ers?)?|follow[- ]?ups?|chase)\b/i;
const WANTS_PAGE = new RegExp(String.raw`^\s*(?:please\s+)?(?:(?:(?:can|could) (?:you|i)|i (?:want|need) to|let me)\s+)?(?:show|open|find|go to|take me to|see|browse)\b`
  + String.raw`|^\s*where (?:is|are|can i (?:find|see))\b|^\s*(?:which|what invoices?|how many|do i have)\b.*\b(?:overdue|unpaid|outstanding)\b`, 'i');
/** "Overdue invoices" names a page. "How do I raise my price with an old client?" only mentions one. */
const namesPage = (text: string) => WANTS_PAGE.test(text) || (!text.includes('?') && text.trim().split(/\s+/).length <= 3);

export interface Here { currency: DraftCurrency; knownClients: readonly string[]; /** Whether Aries AI could answer, now or after the person allows it. */ ai: boolean }

/** What Aries can do without the AI service: read a simple invoice, offer ready-made wording, and open pages. */
export function answerHere(text: string, {currency, knownClients, ai}: Here): DeviceAnswer {
  const known = KNOWN.get(asked(text));
  if (known) return {...known, clear: true};
  const parsed = parseRequest(text, knownClients, currency);
  if (parsed.kind === 'draft' && isEmptyDraft(parsed)) return {text: TELL_ME, clear: ONLY_INVOICE.test(asked(text))};
  if (parsed.kind === 'draft') return {text: 'Here is your invoice. Check it before you use it.', card: {kind: 'draft', proposal: parsed, currency: parsed.currency ?? currency}, clear: isPlainDraft(text, parsed)};
  // A design chat takes these where new designs can be made.
  if (parsed.kind === 'design') return {text: 'I can’t make new designs right now. There are ready-made ones in Templates.', card: {kind: 'page', page: 'templates'}, clear: true};
  if (WANTS_TERMS.test(text)) return {text: 'Here is some ready-made wording. You can edit it after you add it.', card: {kind: 'terms', options: readyTerms(text)}, clear: false};
  if (WANTS_REMINDERS.test(text) && !WANTS_PAGE.test(text)) return {text: 'These are common times to remind a client.', card: USUAL_REMINDERS, clear: false};
  if (parsed.kind === 'navigate' && namesPage(text)) return {text: 'I can take you there.', card: {kind: 'page', page: parsed.target}, clear: WANTS_PAGE.test(text)};
  return {text: 'On this device I can write an invoice from one sentence, offer ready-made terms and open pages. '
    + (ai ? 'Other questions need Aries AI.' : 'Other questions need Aries AI, which isn’t available right now.'), clear: false};
}
