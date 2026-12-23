/* Offline, rule-based request parser. It only proposes a draft for review; it never issues,
   sends, records payments or changes anything without the owner's explicit approval. */

export interface DraftProposal {
  kind: 'draft';
  client: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

export type NavigateTarget = 'invoices' | 'clients' | 'templates' | 'automation';
export type Proposal = DraftProposal | {kind: 'design'; description: string} | {kind: 'navigate'; target: NavigateTarget; label: string} | {kind: 'answer'; text: string} | {kind: 'unknown'};

export const NAVIGATE_LABEL: Record<NavigateTarget, string> = {
  invoices: 'Show invoices', clients: 'Show clients', templates: 'Browse templates', automation: 'Open automated reminders',
};

/** "Design a sage template" asks for a look. A price or quantity still means an invoice. */
const WANTS_DESIGN = /^\s*(?:please\s+)?(?:re)?design\b|\b(?:create|make|build|generate|draw|paint|new|want|need)\b[^.]*\b(?:templates?|backgrounds?|letterhead)\b/i;
const DESIGN_FILLER = /^\s*(?:please\s+)?(?:(?:can|could) you\s+)?(?:i (?:want|need)\s+)?(?:create|make|build|generate|draw|paint|(?:re)?design)?\s*(?:me\s+)?(?:an?|the|my|new)?\s*/i;

const UNIT = /(hours?|hrs?|h|days?|pcs?|pieces?|items?|units?|sessions?|months?|x)\b/i;

function titleCase(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/\b\p{L}/gu, c => c.toLocaleUpperCase());
}

export function parseRequest(input: string, knownClients: readonly string[]): Proposal {
  const text = input.replace(/[\u0000-\u001f]/g, ' ').slice(0, 500);
  const lower = text.toLocaleLowerCase();
  const quantity = /(\d+(?:\.\d{1,3})?)\s*(hours?|hrs?|h|days?|pcs?|pieces?|items?|units?|sessions?|months?)?\s*(?:x|×|at|@)\s*(?:₱|php|\$|usd|€|eur)?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  const priceOnly = /(?:₱|php|\$|€)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  if (!quantity && !priceOnly && WANTS_DESIGN.test(text)) return {kind: 'design', description: text.replace(DESIGN_FILLER, '').trim().slice(0, 240)};
  const wantsInvoice = /\b(invoice|bill|estimate|quote|draft)\b/i.test(text) && /\b(create|make|draft|new|prepare|bill)\b/i.test(text);
  if (wantsInvoice || quantity) {
    const known = knownClients.find(name => lower.includes(name.toLocaleLowerCase()));
    const forMatch = /\bfor\s+([\p{L}][\p{L}\p{N}&'.\- ]{1,60}?)(?=[,.;:]|\s+\d|\s+(?:at|x|×)\b|$)/u.exec(text);
    const description = /\b(?:a|an|the)\s+([\p{L}\- ]{3,40}?)\s+(?:invoice|bill|estimate)\b/iu.exec(text)?.[1];
    const qty = quantity?.[1] ?? '1';
    const unitWord = quantity?.[2] ?? UNIT.exec(text)?.[1] ?? '';
    const price = (quantity?.[3] ?? priceOnly?.[1] ?? '0').replace(/,/g, '');
    return {
      kind: 'draft', client: known ?? titleCase(forMatch?.[1] ?? ''),
      description: titleCase(description ?? 'Services'), quantity: qty,
      unit: /^h(ou)?rs?$|^h$/i.test(unitWord) ? 'hr' : unitWord.toLowerCase().replace(/s$/, '').slice(0, 16),
      unitPrice: /^\d{1,9}(\.\d{1,2})?$/.test(price) ? price : '0',
    };
  }
  if (/\b(remind|reminder|automat|follow[- ]?up|schedule)\b/i.test(lower)) return {kind: 'navigate', target: 'automation', label: NAVIGATE_LABEL.automation};
  if (/\b(overdue|unpaid|outstanding|invoices?)\b/i.test(lower)) return {kind: 'navigate', target: 'invoices', label: NAVIGATE_LABEL.invoices};
  if (/\b(client|customer)s?\b/i.test(lower)) return {kind: 'navigate', target: 'clients', label: NAVIGATE_LABEL.clients};
  if (/\btemplates?\b/i.test(lower)) return {kind: 'navigate', target: 'templates', label: NAVIGATE_LABEL.templates};
  return {kind: 'unknown'};
}
