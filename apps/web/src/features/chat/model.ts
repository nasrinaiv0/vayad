import {isObject} from '../../lib/api';
import {isDesignSet, type DesignSet} from '../design/spec';
import {isText, MAX_LOOK, parseCard, type AnswerCard} from './cards';

const MAX_CHATS = 20;
const MAX_MESSAGES = 60;
/** A person's message. An answer can be longer. */
export const MAX_ASK = 1000;
const MAX_TEXT = 1500;
export const MAX_TITLE = 60;

export type Source = 'model' | 'device';
/** What "Try again" does: ask Aries AI the same thing, or make the same designs. */
export type Retry = 'ask' | {look: string} | null;
interface Base { id: string }
export type Message =
  | Base & {kind: 'person'; text: string}
  /** `nothingDone` marks words that could sound as if something was sent or paid. The app says that nothing was. */
  | Base & {kind: 'text'; text: string; source: Source; note?: string; card?: AnswerCard; nothingDone?: true}
  | Base & {kind: 'designs'; look: string; set: DesignSet; index: number}
  | Base & {kind: 'problem'; text: string; retry: Retry};

/** What a chat is for. In a design chat each message describes a look; anywhere else nothing goes to the design service. */
export type ChatMode = 'general' | 'design';
export interface Chat {id: string; name?: string; mode: ChatMode; look: string; updatedAt: number; messages: readonly Message[]}

/** What the app asks the chat to do when it opens the sheet. The id makes sure each one happens once. */
export type ChatRequest = {id: string} & ({kind: 'message'; text: string} | {kind: 'design'});

export const newId = (): string => crypto.randomUUID();
export const newChat = (mode: ChatMode, now: number): Chat => ({id: newId(), mode, look: '', updatedAt: now, messages: []});

export function chatTitle(chat: Chat): string {
  if (chat.name) return chat.name;
  const first = chat.messages.find(message => message.kind === 'person');
  if (!first) return chat.mode === 'design' ? 'New design' : 'New chat';
  const line = first.text.replace(/\s+/g, ' ').trim();
  return line.length > MAX_TITLE ? line.slice(0, MAX_TITLE - 1).trimEnd() + '…' : line;
}

/** The service reads one short description, so a change ("make it darker") is sent together with the look it changes. */
export function refineLook(before: string, change: string): string {
  const next = change.trim().slice(0, MAX_LOOK);
  const room = MAX_LOOK - next.length - 2;
  if (!before || room < 12) return next;
  return `${before.slice(0, room).replace(/[.\s]+$/, '')}. ${next}`;
}

/* ---- Reading saved chats: only well-formed, bounded values are accepted ------------------------- */

/** Earlier versions saved a draft, a design offer and a link in their own ways. All three are cards now. */
function parseText(id: string, value: Record<string, unknown>): Message | null {
  if (!isText(value.text, MAX_TEXT)) return null;
  const card = parseCard(value.card) ?? (isObject(value.link) ? parseCard({kind: 'page', page: value.link.target}) : null);
  return {id, kind: 'text', text: value.text, source: value.source === 'model' ? 'model' : 'device',
    ...(isText(value.note, MAX_TEXT) ? {note: value.note} : {}), ...(card ? {card} : {}), ...(value.nothingDone === true ? {nothingDone: true} : {})};
}

function parseRetry(value: unknown): Retry {
  if (value === 'ask') return value;
  const look = isObject(value) ? value.look : value;
  return isText(look, MAX_LOOK) ? {look} : null;
}

function parseMessage(value: unknown): Message | null {
  if (!isObject(value) || !isText(value.id, 36)) return null;
  const {id} = value;
  const device = (text: string, card: unknown): Message | null => {
    const parsed = parseCard(card);
    return parsed && {id, kind: 'text', text, source: 'device', card: parsed};
  };
  switch (value.kind) {
    case 'person': return isText(value.text, MAX_ASK) ? {id, kind: 'person', text: value.text} : null;
    case 'text': return parseText(id, value);
    case 'draft': return device('Here is your invoice. Check it before you use it.', value);
    case 'offer': return device('I can design that.', {kind: 'design', look: value.look});
    case 'designs': {
      if (!isText(value.look, MAX_LOOK) || !isDesignSet(value.set)) return null;
      const index = typeof value.index === 'number' && value.set.designs[value.index] ? value.index : 0;
      return {id, kind: 'designs', look: value.look, set: value.set, index};
    }
    case 'problem': return isText(value.text, MAX_TEXT) ? {id, kind: 'problem', text: value.text, retry: parseRetry(value.retry)} : null;
    default: return null;
  }
}

export function parseChats(value: unknown): Chat[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_CHATS).flatMap((chat: unknown): Chat[] => {
    if (!isObject(chat) || !isText(chat.id, 36) || typeof chat.updatedAt !== 'number' || !Number.isFinite(chat.updatedAt) || !Array.isArray(chat.messages)) return [];
    const messages = chat.messages.slice(-MAX_MESSAGES).flatMap((message: unknown) => parseMessage(message) ?? []);
    if (!messages.length) return [];
    return [{id: chat.id, ...(isText(chat.name, MAX_TITLE) && chat.name ? {name: chat.name} : {}), mode: chat.mode === 'design' ? 'design' : 'general', look: isText(chat.look, MAX_LOOK) ? chat.look : '', updatedAt: chat.updatedAt, messages}];
  });
}

/** Newest first, without chats nobody wrote in. */
export const tidyChats = (chats: readonly Chat[]): Chat[] => chats.filter(chat => chat.messages.length > 0)
  .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS)
  .map(chat => chat.messages.length > MAX_MESSAGES ? {...chat, messages: chat.messages.slice(-MAX_MESSAGES)} : chat);
