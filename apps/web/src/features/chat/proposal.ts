import {hideDigits, MONEY, mentions, NUMBER, plain, readCurrency, readDue, UNITS} from './sentence';

/* Offline, rule-based request parser. It only proposes a draft for review; it never issues,
   sends, records payments or changes anything without the owner's explicit approval. */

export interface DraftProposal {
  kind: 'draft';
  client: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  /** Only when the sentence names one. Otherwise the invoice keeps the usual one of this person. */
  currency?: string;
  termsDays?: number;
  /** What the sentence leaves open, as questions for the person. */
  asks?: readonly string[];
}

export const WHICH_CURRENCY = 'Which currency? I kept your usual one.';
const WHEN_DUE = 'When is it due? I kept your usual payment terms.';

export type NavigateTarget = 'invoices' | 'clients' | 'templates' | 'automation';
export type Proposal = DraftProposal | {kind: 'design'; description: string} | {kind: 'navigate'; target: NavigateTarget} | {kind: 'unknown'};

export const NAVIGATE_LABEL: Record<NavigateTarget, string> = {
  invoices: 'Show invoices', clients: 'Show clients', templates: 'Browse templates', automation: 'Open Automation',
};
export const isNavigateTarget = (value: unknown): value is NavigateTarget => typeof value === 'string' && Object.hasOwn(NAVIGATE_LABEL, value);

/** "How do I write a good invoice?" wants an answer. "Can you write one?" wants the invoice. */
const WANTS_ANSWER = /^\s*(?:how|what|why|when|where|which|who|should|is|are|do|does|(?:can|could|may) i(?! (?:have|get)\b))\b/i;

/** "Design a sage template" asks for a look. A price or quantity still means an invoice. */
const WANTS_DESIGN = /^\s*(?:please\s+)?(?:re)?design\b|\b(?:create|make|build|generate|draw|paint|new|want|need)\b[^.]*\b(?:templates?|backgrounds?|letterhead)\b/i;
const DESIGN_FILLER = /^\s*(?:please\s+)?(?:(?:can|could) you\s+)?(?:i (?:want|need)\s+)?(?:create|make|build|generate|draw|paint|(?:re)?design)?\s*(?:me\s+)?(?:an?|the|my|new)?\s*/i;

const QUANTITY = String.raw`(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,3}|,\d{1,2})?)`;
const OF_WORK = String.raw`(?:\b\s*of\s+(\p{L}[\p{L}\- ]{1,60}?))?`;
/** "3 hours of design at 1,500": the quantity, its unit, the work and the price of one. */
const LINE = new RegExp(String.raw`${QUANTITY}\s*(${UNITS})?${OF_WORK}\s*(?:x|×|\bat\b|@)\s*${MONEY}?\s*${NUMBER}`, 'iu');
const AMOUNT = new RegExp(String.raw`${QUANTITY}\s*(${UNITS})\b${OF_WORK}(?=\s*(?:[,.;x×@]|at\b|$))`, 'iu');
/** A name stops at a number, a comma or the next part of the sentence. */
const NAME = String.raw`(\p{L}[\p{L}\p{N}&'’.\- ]{1,60}?)(?=[,.;:!?]|\s+[\d×@${MONEY}]|\s+(?:at|x|for|due|net|payable|within)\b|\s*$)`;
/** Words that follow "invoice" or "bill" without being anyone's name. */
const NOT_A_NAME = 'for|to|of|me|us|is|are|it|an?|the|my|our|list|history|status|numbers?|numbering|templates?|designs?|layouts?|settings|page|details|totals?|terms|polic(?:y|ies)|reminders?|payments?|drafts?|titles?|logos?|colou?rs?|currency|tax|help|pdf|copy|and|or|due|overdue|paid|unpaid';
const LEAD = new RegExp(String.raw`^\s*(?:please\s+)?(?:invoice|bill|charge(?=.*\d))\s+(?:to\s+)?(?!(?:${NOT_A_NAME})\b)${NAME}`, 'iu');
const STARTS_WITH_INVOICE = /^\s*(?:please\s+)?(?:invoice|bill)\s+for\s+\p{L}/iu;
const FOR = new RegExp(String.raw`\bfor\s+${NAME}`, 'giu');
const MARKED = new RegExp(String.raw`${MONEY}\s*${NUMBER}|${NUMBER}\s?${MONEY}`, 'u');
/** One number at the end, as in "for the website, 45000", or right after the name, as in "charge Dirk 500 for a poster". */
const AT_THE_END = new RegExp(String.raw`(?:^|[,:=–]|\b(?:for|at|is|total|price)\b)\s*${NUMBER}\s*[.!]?\s*$`, 'iu');
const AFTER_NAME = new RegExp(String.raw`^\s+${NUMBER}(?=\s*(?:[,.;!]|for\b|$))`, 'iu');
const JOB = /\b(?:an?|the)\s+([\p{L}\- ]{3,40}?)\s+(?:invoice|bill|estimate)\b/iu;
/** A currency written as a word belongs to several countries, or to another one than the person's own. It is asked about, never guessed. */
const MONEY_WORD = /\d\s*(?:dollars?|bucks|euros?|pounds?|pesos?|yen|rupees?|dirhams?|riyals?|francs?)\b/i;
const EVERY_INVOICE = new Set(['new', 'draft', 'quick', 'simple', 'first', 'next', 'blank']);

/** "horizon studio" as "Horizon Studio". Capitals that were typed stay. */
const titled = (text: string) => text.trim().split(/\s+/).map(word => word.charAt(0).toLocaleUpperCase() + word.slice(1)).join(' ');
const bare = (work: string | undefined) => work?.replace(/^\s*(?:an?|the|my|our|your|his|her|their|some)\s+|\s+(?:and|plus|with)\s*$/gi, '').trim() || undefined;
const longest = (names: readonly string[]) => [...names].sort((a, b) => b.length - a.length)[0];

/** Who the invoice is for, and the work when the sentence says "for" twice. The person's own clients come first. */
function parties(text: string, knownClients: readonly string[]): {client: string; work: string | undefined} {
  const own = knownClients.filter(name => mentions(text, name)), lead = LEAD.exec(text)?.[1];
  const jobs = [...text.matchAll(FOR)].map(match => match[1] ?? '');
  const ownIn = (words: string) => longest(own.filter(name => mentions(words, name) || name.toLocaleLowerCase().startsWith(words.toLocaleLowerCase())));
  if (lead) return {client: ownIn(lead) ?? titled(lead), work: jobs[0]};
  const at = jobs.findIndex(words => ownIn(words));
  if (at >= 0) return {client: ownIn(jobs[at] ?? '') ?? '', work: jobs.find((_, index) => index !== at)};
  const mentioned = longest(own);
  return mentioned ? {client: mentioned, work: jobs[0]} : {client: titled(jobs[0] ?? ''), work: jobs[1]};
}

/** One line for one client. What the sentence doesn't say, or says in a way that can be read twice, becomes a question. */
function readDraft(text: string, knownClients: readonly string[], currency: string | null, unclear: boolean): DraftProposal {
  const due = readDue(text), {rest} = due;
  const {client, work} = parties(rest, knownClients), lead = LEAD.exec(rest)?.[0] ?? '', sums = hideDigits(rest, client), line = LINE.exec(sums);
  const single = line ? null : MARKED.exec(sums) ?? AT_THE_END.exec(sums) ?? (lead ? AFTER_NAME.exec(sums.slice(lead.length)) : null);
  const amount = line ?? (single ? null : AMOUNT.exec(sums));
  const named = JOB.exec(rest)?.[1], own = named && !EVERY_INVOICE.has(named.toLowerCase()) ? named : undefined;
  const description = bare(amount?.[3]) ?? own ?? bare(work), unit = amount?.[2] ?? '';
  const price = plain(line?.[4] ?? single?.[1] ?? single?.[2] ?? '0');
  const used = /^\d{1,9}(?:\.\d{1,2})?$/.test(price) ? price : '0', priced = Number(used) > 0;
  // A price that is asked for already says that something is open. Any other number that isn't on the invoice is named.
  const left = priced ? sums.replace((line ?? single)?.[0] ?? '', ' ').match(/(?<![\p{L}\d.,])\d(?:[\d.,]*\d)?/gu) ?? [] : [];
  const unread = left.filter(number => !mentions(client + ' ' + (description ?? ''), number)).slice(0, 3);
  const asks = [...(priced || !(client || description) ? [] : [`What is the price of one for ${description ?? 'the item'}? I left it blank.`]), ...(unclear || (!currency && MONEY_WORD.test(rest)) ? [WHICH_CURRENCY] : []),
    ...(due.unclear ? [WHEN_DUE] : []), ...unread.map(number => `I didn’t use ${number}.`)];
  return {
    kind: 'draft', client: client.slice(0, 120), description: titled(description ?? 'Services').slice(0, 200), quantity: plain(amount?.[1] ?? '1'),
    unit: /^h(ou)?rs?$|^h$/i.test(unit) ? 'hr' : unit.toLowerCase().replace(/s$/, ''), unitPrice: used,
    ...(currency ? {currency} : {}), ...(due.days === null ? {} : {termsDays: due.days}), ...(asks.length ? {asks} : {}),
  };
}

export function parseRequest(input: string, knownClients: readonly string[], home = 'PHP'): Proposal {
  const {text, currency, unclear} = readCurrency(input.replace(/[\u0000-\u001f]/g, ' ').slice(0, 500), home);
  const lower = text.toLocaleLowerCase();
  const line = LINE.test(text), billing = line || LEAD.test(text) || STARTS_WITH_INVOICE.test(text);
  const ordered = MARKED.test(text) || !WANTS_ANSWER.test(text);
  if (!billing && !MARKED.test(text) && ordered && WANTS_DESIGN.test(text)) return {kind: 'design', description: text.replace(DESIGN_FILLER, '').trim().slice(0, 240)};
  if (billing || (ordered && /\b(invoice|bill|estimate|quote|draft)\b/i.test(text) && /\b(?:create|make|write|draft|new|prepare|bill|(?:need|want) an?)\b/i.test(text)))
    return readDraft(text, knownClients, currency, unclear);
  if (/\b(?:remind|automat|follow[- ]?up|schedule)/i.test(lower)) return {kind: 'navigate', target: 'automation'};
  if (/\b(overdue|unpaid|outstanding|invoices?)\b/i.test(lower)) return {kind: 'navigate', target: 'invoices'};
  if (/\b(client|customer)s?\b/i.test(lower)) return {kind: 'navigate', target: 'clients'};
  if (/\btemplates?\b/i.test(lower)) return {kind: 'navigate', target: 'templates'};
  return {kind: 'unknown'};
}
