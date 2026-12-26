import {paymentText, type BusinessProfile} from '../../lib/profile';
import {emptyParty, type SnapshotFields} from '../../lib/snapshotFields';
import type {components} from '../../schema';

type ClientDesign = components['schemas']['ClientDesign'];

/** What a new invoice starts with: the title, sender, payment details and design of the business. */
export function startingFields({profile, sellerName, logo, premium, title}: {
  profile: BusinessProfile | null; sellerName: string; logo: string | null; premium: boolean;
  /** The title of the last invoice, or nothing for the usual one. */
  title: string;
}): SnapshotFields {
  return {
    ...(title ? {document_title: title} : {}),
    sender: {...emptyParty, name: profile?.name || sellerName, address: profile?.address ?? '',
      email: profile?.email ?? '', phone: profile?.phone ?? '', tax_id: profile?.taxId ?? '', website: profile?.website ?? ''},
    presentation: {sender_label: profile?.name || sellerName, tagline: profile?.tagline ?? '',
      logo_png: logo, design: premium ? profile?.design ?? null : null,
      ...(premium && profile?.design && profile.background ? {background: profile.background} : {})},
    payment_instructions: profile && paymentText(profile, premium) || null,
    policies: profile?.policies || null,
    ...(premium && profile?.paymentMethods.length ? {payment_methods: profile.paymentMethods} : {}),
  };
}

/** The same for one client: their email address, and their own design when they have one. */
export function clientFields(fields: SnapshotFields, client: {name: string; email?: string; design?: ClientDesign | null}): SnapshotFields {
  const {presentation} = fields;
  return {...fields,
    ...(client.email ? {customer: {...emptyParty, name: client.name, email: client.email}} : {}),
    ...(client.design && presentation ? {presentation: {...presentation, design: client.design.design, background: client.design.background ?? null}} : {})};
}
