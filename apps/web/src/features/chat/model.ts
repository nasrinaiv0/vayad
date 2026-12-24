import {isObject} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {isDraftCurrency} from '../../lib/markets';
import {isDesignSet, type DesignSet} from '../design/spec';
import type {DraftProposal, NavigateTarget} from './proposal';

export const MAX_LOOK = 240;
const MAX_CHATS = 20;
const MAX_MESSAGES = 60;
const MAX_TEXT = 1000;
const MAX_TITLE = 60;

export type Source = 'model' | 'device';
interface Base { id: string }
export type Message =
  | Base & {kind: 'person'; text: string}
  | Base & {kind: 'text'; text: string; source: Source; note?: string; link?: {target: NavigateTarget; label: string}}
  | Base & {kind: 'draft'; proposal: DraftProposal; currency: DraftCurrency; declined: boolean}
  /** Nothing has been sent yet: the person decides whether this description goes to the design service. */
  | Base & {kind: 'offer'; look: string}
  | Base & {kind: 'designs'; look: string; set: DesignSet; index: number}
  | Base & {kind: 'problem'; text: string; retry: string | null};

/** What a chat is for. In a design chat each message describes a look; anywhere else nothing goes to the design service. */
export type ChatMode = 'general' | 'design';
export interface Chat {id: string; mode: ChatMode; look: string; updatedAt: number; messages: readonly Message[]}

/** What the app asks the chat to do when it opens the sheet. The id makes sure each one happens once. */
export type ChatRequest = {id: string} & ({kind: 'message'; text: string} | {kind: 'design'});

export const newId = (): string => crypto.randomUUID();
export const newChat = (mode: ChatMode, now: number): Chat => ({id: newId(), mode, look: '', updatedAt: now, messages: []});

export function chatTitle(chat: Chat): string {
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

const isText = (value: unknown, most = MAX_TEXT): value is string => typeof value === 'string' && value.length <= most;
const TARGETS: readonly NavigateTarget[] = ['invoices', 'clients', 'templates', 'automation'];

function parseProposal(value: unknown): DraftProposal | null {
  if (!isObject(value)) return null;
  const {client, description, quantity, unit, unitPrice} = value;
  return isText(client, 120) && isText(description, 200) && isText(quantity, 20) && isText(unit, 16) && isText(unitPrice, 20)
    ? {kind: 'draft', client, description, quantity, unit, unitPrice} : null;
}

function parseMessage(value: unknown): Message | null {
  if (!isObject(value) || !isText(value.id, 36)) return null;
  const {id} = value;
  switch (value.kind) {
    case 'person': return isText(value.text) ? {id, kind: 'person', text: value.text} : null;
    case 'text': {
      if (!isText(value.text)) return null;
      const link = isObject(value.link) ? value.link : null;
      const target = TARGETS.find(name => name === link?.target), label = link?.label;
      return {id, kind: 'text', text: value.text, source: value.source === 'model' ? 'model' : 'device',
        ...(isText(value.note) ? {note: value.note} : {}), ...(target && isText(label, 60) ? {link: {target, label}} : {})};
    }
    case 'draft': {
      const proposal = parseProposal(value.proposal);
      return proposal && isDraftCurrency(value.currency) ? {id, kind: 'draft', proposal, currency: value.currency, declined: value.declined === true} : null;
    }
    case 'offer': return isText(value.look, MAX_LOOK) ? {id, kind: 'offer', look: value.look} : null;
    case 'designs': {
      if (!isText(value.look, MAX_LOOK) || !isDesignSet(value.set)) return null;
      const index = typeof value.index === 'number' && value.set.designs[value.index] ? value.index : 0;
      return {id, kind: 'designs', look: value.look, set: value.set, index};
    }
    case 'problem': return isText(value.text) ? {id, kind: 'problem', text: value.text, retry: isText(value.retry, MAX_LOOK) ? value.retry : null} : null;
    default: return null;
  }
}

export function parseChats(value: unknown): Chat[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_CHATS).flatMap((chat: unknown): Chat[] => {
    if (!isObject(chat) || !isText(chat.id, 36) || typeof chat.updatedAt !== 'number' || !Number.isFinite(chat.updatedAt) || !Array.isArray(chat.messages)) return [];
    const messages = chat.messages.slice(-MAX_MESSAGES).flatMap((message: unknown) => parseMessage(message) ?? []);
    if (!messages.length) return [];
    return [{id: chat.id, mode: chat.mode === 'design' ? 'design' : 'general', look: isText(chat.look, MAX_LOOK) ? chat.look : '', updatedAt: chat.updatedAt, messages}];
  });
}

/** Newest first, without chats nobody wrote in. */
export const tidyChats = (chats: readonly Chat[]): Chat[] => chats.filter(chat => chat.messages.length > 0)
  .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS)
  .map(chat => chat.messages.length > MAX_MESSAGES ? {...chat, messages: chat.messages.slice(-MAX_MESSAGES)} : chat);
