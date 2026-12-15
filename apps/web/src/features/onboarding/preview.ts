import {categorySubtitle, type BusinessProfile} from '../../lib/profile';
import type {PremiumContent} from '../design/PremiumInvoice';

/** A blank layout. Only the owner supplies invoice amounts and recipients. */
export function previewContent(profile: BusinessProfile, logoUrl: string | null): PremiumContent {
  return {
    seller: {
      name: profile.name, tagline: profile.tagline, category: categorySubtitle(profile.category), email: profile.email,
      phone: profile.phone, address: profile.address, website: profile.website, taxId: profile.taxId, logo: logoUrl,
      bankName: profile.bankName, accountName: profile.accountName, accountNumber: profile.accountNumber,
    },
    client: 'Your client', number: '', issueDate: null, dueDate: null, terms: '', currency: '',
    lines: [{description: 'Your items', detail: '', quantity: '—', unitPrice: '—', amount: '—'}],
    subtotal: null, discount: null, tax: null, total: null, notes: '', draft: true,
  };
}
