import {useEffect, useState} from 'react';
import {getJson, isObject} from '../../lib/api';
import type {PremiumContent} from './PremiumInvoice';
import {isTemplateSpec, type TemplateSpec} from './spec';

/** Fictional sample business shown inside every design preview. */
export const SAMPLE: PremiumContent = {
  seller: {name: 'Lumen Studio', tagline: 'Design & brand', category: 'Creative studio', email: 'hello@lumen.example', phone: '',
    address: 'Makati City', website: '', taxId: '', logo: null, bankName: '', accountName: '', accountNumber: ''},
  client: 'Harbor & Co.', number: 'INV-0142', issueDate: 'Dec 8, 2026', dueDate: 'Jan 7, 2027', terms: 'Net 30 days', currency: 'PHP',
  lines: [
    {description: 'Brand identity', detail: 'Logo, palette and type', quantity: '1', unitPrice: '₱48,000.00', amount: '₱48,000.00'},
    {description: 'Website design', detail: 'Five pages', quantity: '5', unitPrice: '₱6,500.00', amount: '₱32,500.00'},
    {description: 'Strategy session', detail: 'Half day', quantity: '2', unitPrice: '₱4,000.00', amount: '₱8,000.00'},
  ],
  subtotal: '₱88,500.00', discount: null, tax: null, total: '₱88,500.00', notes: '', draft: false,
};

export type Collection = {status: 'loading'} | {status: 'ready'; designs: TemplateSpec[]} | {status: 'unavailable'};
const isCollection = (v: unknown): v is {designs: TemplateSpec[]} =>
  isObject(v) && Array.isArray(v.designs) && v.designs.length > 0 && v.designs.every(isTemplateSpec);

/** The built-in Vayad premium collection (public previews; no personal data, no AI call). */
export function useDesignCollection(attempt = 0): Collection {
  const [state, setState] = useState<Collection>({status: 'loading'});
  useEffect(() => {
    const controller = new AbortController();
    setState({status: 'loading'});
    getJson('/api/v1/designs/collection', isCollection, controller.signal)
      .then(r => setState({status: 'ready', designs: r.designs}))
      .catch(() => { if (!controller.signal.aborted) setState({status: 'unavailable'}); });
    return () => controller.abort();
  }, [attempt]);
  return state;
}
