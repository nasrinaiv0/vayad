import {useState} from 'react';
import {CreditCard, LockKeyhole, Pencil, QrCode} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {useProfile, type BusinessProfile} from '../../lib/profile';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {MAX_METHODS, type PaymentMethod} from '../design/scan';
import {PaymentMethods} from '../payments/PaymentMethods';
import {PaymentMethodsEditor} from '../payments/PaymentMethodsEditor';
import {LinkRow, ToggleRow} from '../settings/SettingsParts';
import {extraLimit, extraWords, followSaved, sameMethod, withPayment} from './paymentWords';

/** How the client pays: the saved methods, on or off for this invoice, and a line of the owner's own. */
export function PaySheet({kept, profile, premium, offersPlans, onEdit, onPlans, onClose}: {
  kept: SnapshotFields; profile: BusinessProfile | null; premium: boolean; offersPlans: boolean;
  onEdit: (change: (kept: SnapshotFields) => SnapshotFields) => void; onPlans: () => void; onClose: () => void;
}) {
  const {save} = useProfile();
  const toast = useToast();
  const [managing, setManaging] = useState(false);
  const saved = profile?.paymentMethods ?? [];
  const on = kept.payment_methods ?? [];
  const listed = [...saved, ...on.filter(method => !saved.some(other => sameMethod(other, method)))];
  const use = (next: readonly PaymentMethod[]) => onEdit(now => withPayment(now, next, extraWords(now)));

  function saveMethods(next: PaymentMethod[]) {
    if (!profile) return;
    use(followSaved(on, saved, next, MAX_METHODS));
    void save({...profile, paymentMethods: next}).then(
      result => { if (result === 'device-only') toast('Saved on this device. Save them again when you’re connected.', 'info'); },
      () => toast('These payment methods couldn’t be saved. Try again.', 'error'));
  }

  if (managing && profile) return <Dialog open live onClose={onClose} onBack={() => setManaging(false)} title="Payment methods" size="sm" description="Saved to your business for every new invoice.">
    <PaymentMethods profile={profile} onChange={saveMethods}/>
  </Dialog>;

  return <Dialog open live onClose={onClose} title="How to pay" size="sm" footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    {!premium ? <>
      <Words label="Payment instructions" example="Sample Bank, account 0000 0000 00" limit={1000} value={kept.payment_instructions ?? ''} onChange={text => onEdit(now => ({...now, payment_instructions: text || null}))}/>
      {offersPlans && <div className="pay-locked"><p><Icon as={LockKeyhole} size={16}/>{on.length
        ? 'Your saved payment methods stay with this invoice. They print again with Premium.' : 'QR codes and saved payment methods are part of Premium.'}</p>
        <button type="button" className="button secondary block" onClick={onPlans}>Compare plans</button></div>}
    </> : <>
      {listed.length > 0 && <ul className="card grouped editor-options">
        {listed.map((method, index) => {
          const checked = on.some(other => sameMethod(other, method)), full = !checked && on.length >= MAX_METHODS;
          return <ToggleRow key={index} icon={method.code ? QrCode : CreditCard} title={method.name} checked={checked} disabled={full}
            sub={full ? 'Three is the most one invoice can show.' : method.details || 'Prints a QR code'}
            onChange={want => use(want ? listed.filter(other => sameMethod(other, method) || on.some(one => sameMethod(one, other))) : on.filter(other => !sameMethod(other, method)))}/>;
        })}
        {profile && <LinkRow icon={Pencil} title="Edit payment methods" onClick={() => setManaging(true)}/>}
      </ul>}
      {!listed.length && (profile ? <PaymentMethods profile={profile} onChange={saveMethods}/> : <PaymentMethodsEditor value={on} onChange={use}/>)}
      <Words label="Anything else about paying" example="Reference: INV-0110" limit={extraLimit(on)} value={extraWords(kept)} onChange={text => onEdit(now => withPayment(now, now.payment_methods ?? [], text))}/>
    </>}
  </Dialog>;
}

function Words({label, example, limit, value, onChange}: {label: string; example: string; limit: number; value: string; onChange: (text: string) => void}) {
  return <label className="field"><span className="field-label">{label}</span>
    <textarea rows={3} value={value} maxLength={limit} placeholder={example} onChange={event => onChange(event.target.value)}/></label>;
}
