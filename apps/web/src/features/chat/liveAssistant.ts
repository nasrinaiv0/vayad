import type {components} from '../../schema';
import {ApiError, isObject, type Guard} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {localToday} from '../../lib/format';
import {personalRequest} from '../../lib/personalRecords';
import {parseCard, type AnswerCard} from './cards';
import type {Message} from './model';
import {hasPrivateDetails} from './privateDetails';
import {WHICH_CURRENCY} from './proposal';
import {readCurrency} from './sentence';

type Question = components['schemas']['ChatQuestion'];
type Reply = components['schemas']['ChatAnswer'];
type Turn = components['schemas']['Turn'];
export interface LiveAnswer { text: string; card: AnswerCard | null; nothingDone: boolean }

const MAX_TURNS = 12;
const MAX_TURN = 1500;
/** The service reads at most 16 kB, so the oldest messages of a long chat stay behind. */
const MAX_BYTES = 14_000;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const isReply: Guard<Reply> = (value): value is Reply => isObject(value) && value.source === 'model'
  && typeof value.text === 'string' && value.text.trim().length > 0 && value.text.length <= MAX_TURN
  && typeof value.nothing_done === 'boolean' && (value.card === null || isObject(value.card));

/** The service answers with an amount only. Its currency is the one the person named last, never a silent guess. */
function namedCurrency(messages: readonly Message[], usual: DraftCurrency): {currency: string | null; unclear: boolean} {
  for (const message of [...messages].reverse()) {
    const read = message.kind === 'person' ? readCurrency(message.text, usual) : null;
    if (read && (read.currency || read.unclear)) return read;
  }
  return {currency: null, unclear: false};
}

/** The server checked the card. It is read again here, in the app's own names, before anything is shown. */
function cardFrom(card: Reply['card'], messages: readonly Message[], usual: DraftCurrency): AnswerCard | null {
  if (card?.kind === 'draft') {
    const {client, description, quantity, unit, unit_price: unitPrice} = card;
    const {currency, unclear} = namedCurrency(messages, usual);
    return parseCard({kind: 'draft', currency: currency ?? usual, proposal: {client, description, quantity, unit, unitPrice, ...(unclear ? {asks: [WHICH_CURRENCY]} : {})}});
  }
  return parseCard(card?.kind === 'design' ? {kind: 'design', look: card.description} : card);
}

function spoken(message: Message): Turn | null {
  switch (message.kind) {
    case 'person': return {by: 'person', text: message.text};
    case 'text': return {by: 'aries', text: message.text + (message.card?.kind === 'terms' ? message.card.options.map(({title, text}) => `\n${title}: ${text}`).join('') : '')};
    case 'designs': return {by: 'aries', text: 'I made invoice designs: ' + message.set.designs.map(design => design.name).join(', ')};
    case 'problem': return null;
  }
}

/** The end of this chat, without messages that hold a private detail. */
export function turnsOf(messages: readonly Message[]): Turn[] {
  const turns = messages.flatMap(message => {
    const turn = spoken(message);
    return turn && !hasPrivateDetails(turn.text) ? [{...turn, text: turn.text.replace(CONTROL, ' ').slice(0, MAX_TURN)}] : [];
  }).slice(-MAX_TURNS);
  while (turns.length > 1 && new Blob([JSON.stringify(turns)]).size > MAX_BYTES) turns.shift();
  return turns;
}

export async function askAries(owner: string, messages: readonly Message[], {currency, canDesign}: {currency: DraftCurrency; canDesign: boolean}, signal: AbortSignal): Promise<LiveAnswer> {
  const body: Question = {messages: turnsOf(messages), currency, today: localToday(), can: canDesign ? ['design', 'reminders'] : ['reminders']};
  const reply = await personalRequest(owner, '/api/v1/assistant/chat', 'POST', isReply, signal, body);
  return {text: reply.text, card: cardFrom(reply.card, messages, currency), nothingDone: reply.nothing_done};
}

/** Why Aries AI could not answer. What works on this device takes over. */
export function failureOf(error: unknown): string {
  const status = error instanceof ApiError ? error.status : null;
  if (status === 401 || status === 403) return 'Sign in again to use Aries AI.';
  if (status === 422 && error instanceof ApiError) return error.message;
  if (status === 429) return 'The AI service has reached its limit. Try again later.';
  if (status === 0 && !navigator.onLine) return 'You are offline.';
  return 'Aries AI is unavailable right now.';
}
