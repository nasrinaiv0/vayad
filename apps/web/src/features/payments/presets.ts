/** Names people already know, so nobody has to type "GCash". Any other name can be typed. */
export interface Preset { name: string; hint: string }

const BANK: Preset = {name: 'Bank transfer', hint: 'Bank, account name and account number'};
const PAYPAL: Preset = {name: 'PayPal', hint: 'Your PayPal email or paypal.me name'};
const WISE: Preset = {name: 'Wise', hint: 'Your Wise email or account details'};
const LOCAL: Readonly<Record<string, readonly Preset[]>> = {
  PH: [
    {name: 'GCash', hint: 'Account name and mobile number'},
    {name: 'Maya', hint: 'Account name and mobile number'},
    {name: 'QR Ph', hint: 'Account name'},
  ],
  IN: [{name: 'UPI', hint: 'Your UPI ID'}],
  BR: [{name: 'Pix', hint: 'Your Pix key'}],
  TH: [{name: 'PromptPay', hint: 'Account name and phone number'}],
  SG: [{name: 'PayNow', hint: 'Account name and UEN or mobile number'}],
};
const EVERY = [...Object.values(LOCAL).flat(), BANK, PAYPAL, WISE];

/** What people in this country use most, then what works almost anywhere. */
export const presetsFor = (country: string): readonly Preset[] => [...(LOCAL[country] ?? []), BANK, PAYPAL, WISE];

export const hintFor = (name: string): string =>
  EVERY.find(preset => preset.name.toLowerCase() === name.trim().toLowerCase())?.hint ?? 'Account name, number or email';
