import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {useDraft} from '../../lib/draft';
import {PREFERENCE_DEFAULTS, resetPreferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';

/** Resets display and format preferences only. Invoices, business details and saved records are untouched. */
export function ResetPreferences() {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  return <div className="card panel-card">
    <p>Puts colours, text, formats and alerts back to how they were. Your invoices and records stay.</p>
    <div><button type="button" className="button secondary" onClick={() => setConfirm(true)}>Reset preferences</button></div>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Reset preferences?" size="sm" description="Your invoices and records stay as they are.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button primary" onClick={() => { resetPreferences(); setMessage('Preferences reset.'); setConfirm(false); }}>Reset</button>
      </div>
    </Dialog>
  </div>;
}

export function ClearData({onClear}: {onClear: () => void}) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const {clearDeviceDraft} = useDraft();
  const {forgetOnDevice} = useProfile();

  function clear() {
    const cleared = clearDeviceDraft(PREFERENCE_DEFAULTS);
    if (cleared) {
      resetPreferences();
      onClear();
      forgetOnDevice();
    }
    setMessage(cleared ? 'This device is cleared and your preferences are reset.' : 'This browser couldn’t clear all data. Keep your device private. Allow storage or remove Vayad site data in your browser settings.');
    setConfirm(false);
  }

  return <div className="card panel-card">
    <p>Removes the open invoice, contacts, chats and business details from this device and resets your preferences. What is saved to your account stays there.</p>
    <div><button type="button" className="button danger" onClick={() => setConfirm(true)}>Clear data on this device</button></div>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Clear local data?" size="sm"
      description="Your open invoice, contacts, chats and business details leave this device. You can’t undo this. Take a copy first if you need one.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button danger" onClick={clear}>Clear</button>
      </div>
    </Dialog>
  </div>;
}
