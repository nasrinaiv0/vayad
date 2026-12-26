import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {navigate} from '../../lib/router';

/** A privacy action for installations that used to allow unsigned drafts.
 * Never read the record values, restore them into an account or start a new draft. */
const previousKeys = ['draft','contacts','draft-sender','draft-logo','profile'].map(key => 'vayad.' + key + '.local-v1');

export default function PreviousLocalData() {
  const [confirm,setConfirm] = useState(false);
  const [result,setResult] = useState<'cleared'|'blocked'>();
  function clear() {
    try {
      // Invalidate older tabs before removing records so a late save cannot restore them.
      localStorage.setItem('vayad.local-cleared', crypto.randomUUID());
      for (const key of previousKeys) localStorage.removeItem(key);
      setResult('cleared');
    } catch {
      setResult('blocked');
    }
    setConfirm(false);
  }
  return <main className="content full-screen">
    <div className="deletion-review panel-stack">
      <h1>Previous local data</h1>
      <p>Older versions of Vayad could save invoices and contacts here without an account.
        Clearing them affects only this browser or app. Your accounts stay separate.</p>
      {result === 'cleared' ? <p role="status">Previous local data cleared.</p> :
        <button type="button" className="button danger" onClick={() => setConfirm(true)}>Clear previous local data</button>}
      {result === 'blocked' && <p role="alert">Vayad couldn’t clear all data. Allow storage in this browser and try again.</p>}
      <button type="button" className="button secondary" onClick={() => navigate({view:'start'}, {replace:true})}>Back to Vayad</button>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Clear previous local data?" size="sm"
        description="Any invoices, contacts and sender details saved here without an account will be erased. This cannot be undone.">
        <div className="button-row stretch">
          <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" className="button danger" onClick={clear}>Clear</button>
        </div>
      </Dialog>
    </div>
  </main>;
}
