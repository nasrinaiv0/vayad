/* The same rules as services/api/assistant_cards.py, so a person is told before anything leaves the device. */
const DATE = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\b/g;
const PRIVATE: readonly RegExp[] = [
  /[^\s@]@[^\s@]+\.[^\s@]/,
  /\bpass(?:word|code|phrase)\b\s*(?:is\b|:|=)\s*\S|\b(?:pin|otp|cvv|cvc)\b\D{0,12}\d{3,8}\b/i,
  /\b(?:(?:account|acct|card|routing|tax|vat|passport)\s*(?:id|no|num|number|#)|acct|tin|ssn|sss|iban|swift|sort code)\b\D{0,16}\d(?:[ -]?\d){4,}/i,
  /\b[A-Z]{2}\d{2} ?(?:[A-Z0-9]{4} ?){2,7}[A-Z0-9]{1,4}\b/,
  /\d{10}|\b\d{2,4}(?:-\d{2,5}){2,}\b|(?:\+|\b0)\d{1,3}(?:[ ().-]{1,2}\d{2,4}){2,}/,
];
const CARD = /\b\d{4}(?:[ -]?\d{4}){2}[ -]?\d{1,7}\b/g;

function isCard(digits: string): boolean {
  const sum = [...digits].reverse().reduce((total, digit, i) => {
    const value = Number(digit) * (i % 2 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** A password or code, an email address, or a card, bank, tax or phone number. Amounts and dates are fine. */
export function hasPrivateDetails(text: string): boolean {
  const plain = text.replace(DATE, ' ');
  return PRIVATE.some(rule => rule.test(plain)) || (plain.match(CARD) ?? []).some(found => isCard(found.replace(/\D/g, '')));
}

export const PRIVATE_DETAILS = 'Take out passwords, email addresses, and card, bank, tax or phone numbers. Aries doesn’t need them. Nothing was sent.';
