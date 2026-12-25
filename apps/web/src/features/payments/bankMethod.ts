import type {BusinessProfile} from '../../lib/profile';
import {isPaymentMethod, MAX_METHODS, type PaymentMethod} from '../design/scan';

type BankDetails = Pick<BusinessProfile, 'bankName' | 'accountName' | 'accountNumber' | 'paymentMethods'>;

/**
 * The bank details every plan has, as a payment method. An invoice prints either the methods or the bank
 * details, so without this somebody who adds GCash would stop printing their bank account and not notice.
 * Null when there are none, when they are already in a method, or when there is no room.
 */
export function bankMethod({bankName, accountName, accountNumber, paymentMethods}: BankDetails): PaymentMethod | null {
  const details = [bankName, accountName, accountNumber].map(text => text.trim()).filter(Boolean).join('\n');
  const account = accountNumber.trim() || details;
  const method: PaymentMethod = {name: 'Bank transfer', details, code: null};
  const listed = paymentMethods.some(saved => saved.details.includes(account));
  return details && !listed && paymentMethods.length < MAX_METHODS && isPaymentMethod(method) ? method : null;
}
