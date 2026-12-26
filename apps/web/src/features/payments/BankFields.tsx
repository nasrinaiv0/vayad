import type {BusinessProfile} from '../../lib/profile';

/** The bank details every plan can print, without a QR code. */
export function BankFields({profile, onChange}: {profile: BusinessProfile; onChange: (key: 'bankName' | 'accountName' | 'accountNumber', value: string) => void}) {
  return <>
    <div className="ob-pair">
      <label className="field"><span className="field-label">Bank</span><input maxLength={60} value={profile.bankName} onChange={e => onChange('bankName', e.target.value)}/></label>
      <label className="field"><span className="field-label">Account name</span><input maxLength={80} value={profile.accountName} onChange={e => onChange('accountName', e.target.value)}/></label>
    </div>
    <label className="field"><span className="field-label">Account number</span><input maxLength={40} inputMode="numeric" value={profile.accountNumber} onChange={e => onChange('accountNumber', e.target.value)}/></label>
  </>;
}
