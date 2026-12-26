import {useState} from 'react';
import {LockKeyhole} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {useToast} from '../../components/ui/Toast';
import {usePremiumDesigns} from '../../lib/entitlement';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import {MAX_METHODS, type PaymentMethod} from '../design/scan';
import {ProfileFailed} from '../settings/ProfileFailed';
import {PaymentMethods} from './PaymentMethods';
import './payments.css';

/** Payment methods in Settings. Every change is saved at once and printed on new invoices. */
export function PaymentMethodsPanel({onOpen}: {onOpen: (route: Route) => void}) {
  const premium = usePremiumDesigns();
  const {state, save} = useProfile();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  if (state.status === 'loading') return <PanelSkeleton label="Loading your payment methods" rows={2}/>;
  if (state.status === 'failed') return <ProfileFailed/>;
  const {profile} = state;
  if (!premium) return <Locked onOpen={onOpen}/>;
  if (!profile) {
    return <section className="card panel-card" aria-label="Payment methods">
      <p>Add your name or logo first. Then your payment methods print on every new invoice.</p>
      <button type="button" className="button primary" onClick={() => onOpen({view: 'welcome'})}>Set up your details</button>
    </section>;
  }

  async function change(paymentMethods: PaymentMethod[]) {
    if (!profile) return;
    setSaving(true);
    const result = await save({...profile, paymentMethods});
    setSaving(false);
    toast(result === 'saved' ? 'Payment methods saved' : 'Payment methods saved on this device', result === 'saved' ? 'success' : 'info');
  }
  return <section className="card panel-card payment-panel" aria-label="Payment methods" aria-busy={saving}>
    <p className="muted-note">Up to three, one below the other, on every new invoice.</p>
    <PaymentMethods profile={profile} onChange={next => void change(next)}/>
    {!profile.design && profile.paymentMethods.some(method => method.code) && <div className="payment-bank">
      <p><strong>Standard design</strong> Prints the details without the QR codes. The premium designs print both.</p>
      <button type="button" className="button secondary small" onClick={() => onOpen({view: 'templates'})}>See designs</button>
    </div>}
  </section>;
}

/** What it does, and one way to get it. Methods from an earlier plan stay in the profile and aren't printed. */
function Locked({onOpen}: {onOpen: (route: Route) => void}) {
  return <section className="card panel-card payment-locked" aria-label="Payment methods">
    <p className="payment-locked-title"><Icon as={LockKeyhole} size={18}/><strong>QR codes and more ways to pay</strong></p>
    <p>With Premium, an invoice can show up to {MAX_METHODS} payment methods, each with its own QR code. On Free, you can write how to pay you in the notes.</p>
    <p>Had Premium before? The methods you saved come back with it.</p>
    <button type="button" className="button secondary" onClick={() => onOpen({view: 'premium'})}>Compare plans</button>
  </section>;
}
