import {categorySubtitle, type BusinessProfile} from '../../lib/profile';
import type {PremiumContent} from '../design/PremiumInvoice';

/** Sample content for design previews: the user's own details, illustrative items. */
export function previewContent(profile: BusinessProfile, logoUrl: string | null): PremiumContent {
  return {
    seller: {
      name: profile.name, tagline: profile.tagline, category: categorySubtitle(profile.category), email: profile.email,
      phone: profile.phone, address: profile.address, website: profile.website, taxId: profile.taxId, logo: logoUrl,
      bankName: profile.bankName, accountName: profile.accountName, accountNumber: profile.accountNumber,
    },
    client: 'Your client', number: 'INV-0001', issueDate: 'Today', dueDate: 'In 30 days', terms: 'Net 30 days', currency: 'PHP',
    lines: [
      {description: 'Signature service', detail: 'Your items appear here', quantity: '1', unitPrice: '12,000.00', amount: '12,000.00'},
      {description: 'Add-on package', detail: 'Quantities and prices you enter', quantity: '2', unitPrice: '1,500.00', amount: '3,000.00'},
    ],
    subtotal: '15,000.00', discount: null, tax: null, total: 'PHP 15,000.00', notes: '', draft: true,
  };
}
