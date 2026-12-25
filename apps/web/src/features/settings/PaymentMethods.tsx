import {useState} from 'react';
import {EmptyState} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {emptyProfile, useProfile} from '../../lib/profile';
import type {PaymentMethod} from '../design/scan';
import {PaymentMethodsEditor} from '../payments/PaymentMethodsEditor';
import {ScopeNote} from './SettingsParts';

/** The ways to be paid that every new invoice prints. */
export function PaymentMethods() {
  const {state, save} = useProfile();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (state.status === 'loading') return <PanelSkeleton label="Loading your payment methods" rows={2}/>;
  const profile = state.profile ?? emptyProfile('personal');

  async function store(paymentMethods: PaymentMethod[]) {
    setBusy(true);
    const result = await save({...profile, paymentMethods});
    setMessage(result === 'saved' ? 'Payment methods saved.' : 'Saved on this device only. Check your connection and change it again to save it to your account.');
    setBusy(false);
  }

  return <div className="panel-stack">
    <ScopeNote scope="account"/>
    <section className="card panel-card" aria-label="Your payment methods">
      {profile.paymentMethods.length === 0 && <EmptyState small title="No payment methods yet">Add up to three ways for clients to pay you, each with its own QR code.</EmptyState>}
      <PaymentMethodsEditor value={profile.paymentMethods} disabled={busy} onChange={next => void store(next)}/>
      <p className="field-hint" role="status">{message}</p>
    </section>
    <p className="fine-print">New invoices print these. Clients pay you directly: Vayad never collects or holds the money. Leave out card numbers and passwords.</p>
  </div>;
}
