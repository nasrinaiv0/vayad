import {isObject} from '../../lib/api';

export interface TermsText { title: string; text: string }
export interface TermsOption extends TermsText { id: string; /** Words in a question that this wording answers. */ about: RegExp }
export const MAX_TERMS = 1000;
/** Shown in an empty box for terms, in setup and in Settings. */
export const TERMS_EXAMPLE = 'When payment is due and how changes are agreed';
const MAX_NAME = 60;

const isFilled = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most && value.trim().length > 0;
export const isTermsText = (value: unknown): value is TermsText => isObject(value) && isFilled(value.title, MAX_NAME) && isFilled(value.text, MAX_TERMS);

/** Offered without AI, on every plan. */
export const TERMS: readonly TermsOption[] = [
  {id: 'simple', title: 'Short and simple', about: /\bsimple\b|\bshort\b/i, text: 'Please pay by the due date. Contact us before then if something needs to change.'},
  {id: 'deposit', title: 'Deposit first', about: /\bdeposits?\b|\bdown ?payments?\b/i, text: 'Work starts after a 50% deposit. The balance is due when the work is delivered.'},
  {id: 'changes', title: 'Changes and extras', about: /\bchanges?\b|\bextras?\b|\brevisions?\b|\bscope\b/i, text: 'The price covers the work listed here. Changes are quoted and agreed in writing before we start them.'},
  {id: 'late', title: 'Late payment', about: /\blate\b|\boverdue\b/i, text: 'If a payment is late, we will send a reminder and agree on a new date with you. Work may pause until the balance is paid.'},
  {id: 'refunds', title: 'Refunds and cancelling', about: /\brefunds?\b|\bcancel/i, text: 'If you cancel before work starts, we return your deposit. After work starts, you pay for what is done up to that day.'},
  {id: 'delivery', title: 'Delivery', about: /\bdeliver|\bshipping\b/i, text: 'We deliver on the date we agreed. If something we need from you arrives late, the delivery date moves by the same time.'},
  {id: 'ownership', title: 'Who owns the work', about: /\bown|\bcopyright\b|\brights\b|\busage\b/i, text: 'The finished work is yours once the invoice is paid in full. Until then, please do not publish it or pass it on.'},
];

/** Three ready-made texts, the ones that answer the question first. */
export function readyTerms(question: string): readonly TermsText[] {
  const fits = (option: TermsOption) => option.about.test(question) ? 0 : 1;
  return [...TERMS].sort((a, b) => fits(a) - fits(b)).slice(0, 3).map(({title, text}) => ({title, text}));
}
