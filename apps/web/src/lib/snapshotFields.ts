import type {components} from '../schema';
import {isBackground} from '../features/design/background';
import {isPaymentMethods} from '../features/design/scan';
import {isTemplateSpec} from '../features/design/spec';
import {isObject} from './api';
import {catalogTemplateFromReference} from './catalogTemplate';
import {isDraftLogo} from './draftLogo';

type Content = components['schemas']['DraftContent'];
export type SnapshotFields = Pick<Content, 'sender' | 'customer' | 'draft_number' | 'reference' | 'payment_instructions' | 'payment_methods' | 'policies' | 'presentation' | 'custom_fields'>;
export type Party = components['schemas']['DraftParty'];
export const emptyParty: Party = {name: '', address: '', email: '', phone: '', tax_id: '', website: ''};
const partyLimits = {name: 120, address: 1000, email: 254, phone: 80, tax_id: 80, website: 254} satisfies Record<keyof Party, number>;
const optional = <T>(value: unknown, check: (item: unknown) => item is T) => value == null || check(value);
const stringWithin = (limit: number) => (value: unknown): value is string => typeof value === 'string' && [...value].length <= limit;

export function isParty(value: unknown): value is Party {
  return isObject(value) && Object.entries(partyLimits).every(([key, limit]) => stringWithin(limit)(value[key]));
}

function isPresentation(value: unknown): value is NonNullable<Content['presentation']> {
  return isObject(value) && stringWithin(120)(value.sender_label) && stringWithin(80)(value.tagline) &&
    optional(value.logo_png, (logo): logo is string => typeof logo === 'string' && isDraftLogo(logo)) &&
    optional(value.design, isTemplateSpec) &&
    (value.background == null || (value.design != null && isBackground(value.background))) &&
    (value.catalog_template == null || (value.design == null && isObject(value.catalog_template) &&
      Object.keys(value.catalog_template).length === 2 &&
      catalogTemplateFromReference(value.catalog_template) !== undefined));
}

function isCustomFields(value: unknown): value is Record<string, string> {
  return isObject(value) && Object.keys(value).length <= 16 && Object.entries(value).every(([name, text]) =>
    name.length > 0 && [...name].length <= 64 && !/[\u0000-\u001f\u007f]/.test(name) && stringWithin(1000)(text));
}

export function isSnapshotFields(value: unknown): value is SnapshotFields {
  return isObject(value) && optional(value.sender, isParty) && optional(value.customer, isParty) &&
    optional(value.draft_number, stringWithin(80)) && optional(value.reference, stringWithin(80)) &&
    optional(value.payment_instructions, stringWithin(1000)) && optional(value.payment_methods, isPaymentMethods) &&
    optional(value.policies, stringWithin(1000)) && optional(value.presentation, isPresentation) &&
    optional(value.custom_fields, isCustomFields);
}

export function snapshotFields({sender, customer, draft_number, reference, payment_instructions, payment_methods, policies, presentation, custom_fields}: SnapshotFields): SnapshotFields {
  return {sender: sender ?? null, customer: customer ?? null, draft_number: draft_number ?? null,
    reference: reference ?? null, payment_instructions: payment_instructions ?? null, payment_methods: payment_methods?.length ? payment_methods : null, policies: policies ?? null, presentation: presentation ?? null,
    custom_fields: custom_fields ?? null};
}
