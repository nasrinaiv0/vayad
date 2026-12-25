export interface TermsText { title: string; text: string }
export interface TermsOption extends TermsText { id: string }
export const MAX_TERMS = 1000;

/** Offered without AI, on every plan. */
export const TERMS: readonly TermsOption[] = [
  {id: 'simple', title: 'Short and simple', text: 'Please pay by the due date. Contact us before then if something needs to change.'},
  {id: 'deposit', title: 'Deposit first', text: 'Work starts after a 50% deposit. The balance is due when the work is delivered.'},
  {id: 'changes', title: 'Changes and extras', text: 'The price covers the work listed here. Changes are quoted and agreed in writing before we start them.'},
];
