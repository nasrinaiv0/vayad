import type {BusinessProfile} from '../../lib/profile';
import type {PaymentMethod} from '../design/scan';
import {bankMethod} from './bankMethod';
import {PaymentMethodsEditor} from './PaymentMethodsEditor';

/** A profile's payment methods, with an offer to keep printing the bank details it already has. */
export function PaymentMethods({profile, onChange, disabled = false}: {
  profile: BusinessProfile; onChange: (next: PaymentMethod[]) => void; disabled?: boolean;
}) {
  const bank = bankMethod(profile);
  return <>
    {bank && <div className="payment-bank">
      <p><strong>{profile.bankName || 'Your bank details'}</strong> {profile.paymentMethods.length ? 'Not printed while you use the methods below.' : 'Printed until you add a method.'}</p>
      <button type="button" className="button secondary small" disabled={disabled} onClick={() => onChange([bank, ...profile.paymentMethods])}>Add as a method</button>
    </div>}
    <PaymentMethodsEditor value={profile.paymentMethods} onChange={onChange} disabled={disabled}/>
  </>;
}
