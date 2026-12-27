import {isInt, isObject} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {isDraftCurrency} from '../../lib/markets';
import {isTermsText, type TermsText} from '../terms/terms';
import {isNavigateTarget, type DraftProposal, type NavigateTarget} from './proposal';

export const MAX_LOOK = 240;
export type ReminderStep = {when: 'before' | 'on' | 'after'; days: number};

/** What an answer can carry. A card opens something for the person to check; it never does anything by itself. */
export type AnswerCard =
  | {kind: 'draft'; proposal: DraftProposal; currency: DraftCurrency}
  | {kind: 'terms'; options: readonly TermsText[]}
  | {kind: 'design'; look: string}
  | {kind: 'reminders'; steps: readonly ReminderStep[]}
  | {kind: 'page'; page: NavigateTarget};

export const isText = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most;
const isFilled = (value: unknown, most: number): value is string => isText(value, most) && value.trim().length > 0;

export function parseProposal(value: unknown): DraftProposal | null {
  if (!isObject(value)) return null;
  const {client, description, quantity, unit, unitPrice, termsDays} = value;
  const asks = listOf(value.asks, 5, ask => isFilled(ask, 300));
  return isText(client, 120) && isText(description, 200) && isText(quantity, 20) && isText(unit, 16) && isText(unitPrice, 20)
    ? {kind: 'draft', client, description, quantity, unit, unitPrice, ...(isDraftCurrency(value.currency) ? {currency: value.currency} : {}),
      ...(isInt(termsDays) ? {termsDays} : {}), ...(asks ? {asks} : {})} : null;
}

function isStep(value: unknown): value is ReminderStep {
  return isObject(value) && isInt(value.days) && value.days >= 0 && value.days <= 90
    && (value.when === 'on' ? value.days === 0 : (value.when === 'before' || value.when === 'after') && value.days > 0);
}

function listOf<T>(value: unknown, most: number, check: (item: unknown) => item is T): T[] | null {
  return Array.isArray(value) && value.length > 0 && value.length <= most && value.every(check) ? value : null;
}

/** Reads a card saved on this device or built from the server's answer. Anything unexpected gives no card. */
export function parseCard(value: unknown): AnswerCard | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case 'draft': {
      const proposal = parseProposal(value.proposal);
      return proposal && isDraftCurrency(value.currency) ? {kind: 'draft', proposal, currency: value.currency} : null;
    }
    case 'terms': {
      const options = listOf(value.options, 3, isTermsText);
      return options && {kind: 'terms', options: options.map(({title, text}) => ({title, text}))};
    }
    case 'design': return isFilled(value.look, MAX_LOOK) ? {kind: 'design', look: value.look} : null;
    case 'reminders': {
      const steps = listOf(value.steps, 5, isStep);
      return steps && {kind: 'reminders', steps: steps.map(({when, days}) => ({when, days}))};
    }
    case 'page': return isNavigateTarget(value.page) ? {kind: 'page', page: value.page} : null;
    default: return null;
  }
}
