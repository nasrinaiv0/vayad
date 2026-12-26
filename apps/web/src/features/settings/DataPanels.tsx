import type {User} from '@supabase/supabase-js';
import {deviceRecordsFor} from '../../lib/draft';
import {useSubscription} from '../../lib/entitlement';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {ClearData, ResetPreferences} from './ClearData';
import {DeviceExport, PersonalExport} from './DataCopies';
import {DraftBackup} from './DraftBackup';
import {Block, Info} from './SettingsParts';

/** Copies first, then where things are kept, then the two ways to start over. */
export function DataStorage({user, owner, onSignIn, onOpen, onClear}: {
  user: User | null; owner: string; onSignIn: () => void; onOpen: (route: Route) => void; onClear: () => void;
}) {
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  return <div className="panel-stack">
    <Block anchor="export" title="Export a copy">
      {user && <PersonalExport key={user.id} user={user} onSignIn={onSignIn} onOpen={onOpen}/>}
      <DeviceExport owner={owner}/>
    </Block>
    <Block anchor="backup" title="Backup & restore"><DraftBackup onOpen={onOpen}/></Block>
    <Block anchor="sync" title="Cloud sync">
      {user ? <Info rows={[
        ['Clients', 'Saved in your private workspace'],
        ['Invoices', capabilities?.complete_drafts_configured === true
          ? 'Saved when you choose Save, and open on your other devices'
          : 'Currency, quantities and prices only'],
      ]}/> : <p className="card panel-card">Sign in to keep invoices and clients in your account.</p>}
    </Block>
    <Block anchor="storage" title="Storage on this device"><Storage owner={owner} paid={paid}/></Block>
    <Block anchor="reset" title="Reset preferences"><ResetPreferences/></Block>
    <Block anchor="clear" title="Clear records"><ClearData onClear={onClear}/></Block>
  </div>;
}

function Storage({owner, paid}: {owner: string; paid: boolean}) {
  let records: string[];
  try {
    records = Object.values(deviceRecordsFor(owner));
  } catch {
    return <p className="card panel-card">Allow storage in your browser to check what’s saved.</p>;
  }
  const bytes = records.reduce((n, value) => n + value.length * 2, 0);
  return <Info rows={[
    ['Items stored', String(records.length)],
    ['Approximate size', bytes < 1024 ? 'Less than 1 KB' : Math.round(bytes / 1024).toLocaleString() + ' KB'],
    ['Contents', 'Open invoice, contacts, chats, business and payment details, and preferences'],
    ['Without a connection', paid ? 'You can write in the open invoice. Totals, saved invoices and clients need a connection.' : 'You can write in your invoice. Totals and PDFs need a connection.'],
  ]} note="Logging out removes everything here except your preferences."/>;
}
