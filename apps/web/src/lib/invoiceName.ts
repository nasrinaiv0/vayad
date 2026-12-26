/** An invoice in a sentence: "Invoice INV-7". A number that already says so isn't given the word twice. */
export function invoiceName(label: string): string {
  if (/^(?:estimate|invoice)$/i.test(label)) return 'Invoice';
  return /^invoice\b/i.test(label) ? label : `Invoice ${label}`;
}
