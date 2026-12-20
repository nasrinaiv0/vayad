import {useSubscription} from '../../lib/entitlement';
import {useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {FilePicker} from '../../components/ui/FilePicker';
import {ApiError, isObject} from '../../lib/api';
import {deviceKeysFor, parseDraft, useDraft, type Draft} from '../../lib/draft';
import {assertPersonalSession, collectPersonalRecords} from '../../lib/personalRecords';
import {resetPreferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {workspace} from '../../utils/supabase/client';
import {Block, Info} from './SettingsParts';

export function Storage({owner}: {owner: string}) {
  const keys = deviceKeysFor(owner);
  const bytes = keys.reduce((n, k) => n + (localStorage.getItem(k)?.length ?? 0) * 2, 0);
  const {local}=useWorkspaceData();
  const note = local ? 'This browser holds the local draft and contacts. Signing in does not move or delete them.' : 'Only records for this workspace are shown. Business details may include bank information. Your draft, contacts and business details are removed when you sign out. Preferences stay on this device.';
  return <Info rows={[['Items stored', String(keys.length)], ['Approximate size', bytes < 1024 ? 'Less than 1 KB' : Math.round(bytes / 1024).toLocaleString() + ' KB'], ['Contents', 'Preferences, draft, contacts and business details']]} note={note}/>;
}

export function ClearData({onClear}:{onClear:()=>void}) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const {clearDeviceDraft} = useDraft();
  const {forgetOnDevice} = useProfile();
  return <div className="card panel-card">
    <p>Clears the local draft, contacts and business details. Resets preferences for this browser. Cloud records stay saved.</p>
    <button type="button" className="button danger" onClick={() => setConfirm(true)}>Clear data on this device</button>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Clear local data?" size="sm" description="Your local draft, contacts and business details will be erased. This cannot be undone.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button danger" onClick={() => {
          onClear();
          const cleared = clearDeviceDraft(resetPreferences());
          forgetOnDevice();
          setMessage(cleared ? 'Device draft cleared and preferences reset.' : 'This browser did not allow Vayad to clear the saved draft.');
          setConfirm(false);
        }}>Clear</button>
      </div>
    </Dialog>
  </div>;
}

export function DraftBackup({onOpen}: {onOpen: (route: Route) => void}) {
  const {draft, replace} = useDraft();
  const [pending, setPending] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  function download() {
    const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = draft;
    downloadJson('vayad-draft-backup.json', {format: 'vayad-draft', version: 1, draft: portable});
  }
  async function load(file: File): Promise<boolean> {
    try {
      if (file.size > 512 * 1024) throw new Error();
      const backup: unknown = JSON.parse(await file.text());
      const restored = isObject(backup) && backup.format === 'vayad-draft' && backup.version === 1 ? parseDraft(backup.draft) : null;
      if (!restored) throw new Error();
      setMessage('');
      const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = restored;
      setPending(portable);
      return true;
    } catch {
      setMessage('Choose a valid Vayad draft backup under 512 KB.');
      return false;
    }
  }
  return <section className="card panel-card" aria-labelledby="draft-backup-title">
    <h2 id="draft-backup-title">Draft backup</h2>
    <p>Download the draft you’re editing as a file, or restore one from a Vayad backup. Backups can contain client details and amounts.</p>
    <div className="button-row"><button type="button" className="button secondary" onClick={download}>Download draft backup</button></div>
    <FilePicker label="Choose a backup to restore" accept="application/json,.json" hint="A Vayad .json backup under 512 KB" onFile={load}/>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={pending !== null} onClose={() => setPending(null)} title="Restore this draft?" size="sm" description="Restoring will replace the draft currently open on this device.">
      <div className="button-row stretch"><button type="button" className="button secondary" onClick={() => setPending(null)}>Cancel</button>
        <button type="button" className="button primary" onClick={() => {
          if (!pending) return;
          replace(pending);
          setPending(null);
          onOpen({view: 'invoice-editor'});
        }}>Restore draft</button></div>
    </Dialog>
  </section>;
}

export function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DeviceExport({owner}: {owner: string}) {
  const [error, setError] = useState(false);
  return <section className="card panel-card" aria-labelledby="device-export-title"><h2 id="device-export-title">This device</h2>
    <p>Includes preferences, your draft, contacts and business details, including saved bank information. Keep this file private.</p>
    <div><button type="button" className="button secondary" onClick={() => {
      try {
        const data = Object.fromEntries(deviceKeysFor(owner).map(key => [key, localStorage.getItem(key)]));
        downloadJson('vayad-device-export.json', {exported_at: new Date().toISOString(), data});
        setError(false);
      } catch {
        setError(true);
      }
    }}>Export device data</button></div>
    {error && <p role="alert">Device data could not be read.</p>}</section>;
}

export function PersonalExport({user, onSignIn, onOpen, inPrivacy}: {inPrivacy?: boolean; user: User | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const {capabilities} = useWorkspaceData();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function download() {
    if (!workspace || !user || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const token = await assertPersonalSession(user.id, controller.signal);
      const {data, error} = await workspace.rpc('export_personal_records')
        .setHeader('Authorization', 'Bearer ' + token).abortSignal(controller.signal);
      await assertPersonalSession(user.id, controller.signal);
      if (error?.code === '54000') {
        if (capabilities?.draft_privacy_configured === true) {
          const records = await collectPersonalRecords(user.id, controller.signal);
          controller.signal.throwIfAborted();
          downloadJson('vayad-personal-records.json', records);
          setMessage('Download started.');
        } else {
          setMessage('Your records exceed the direct download limit. Use the privacy request form to ask for an export.');
        }
      } else if (error || !isObject(data) || data.version !== 1 || typeof data.exported_at !== 'string' ||
          !Array.isArray(data.drafts) || !Array.isArray(data.clients) || !Array.isArray(data.recurring_drafts) ||
          !Array.isArray(data.recurring_runs) || !Array.isArray(data.privacy_requests) ||
          (data.business_profile != null && !isObject(data.business_profile))) {
        setMessage('Could not download your personal records. Try again.');
      } else {
        downloadJson('vayad-personal-records.json', {
          version: data.version, exported_at: data.exported_at, drafts: data.drafts, clients: data.clients,
          recurring_drafts: data.recurring_drafts, recurring_runs: data.recurring_runs, privacy_requests: data.privacy_requests,
          ...(Object.hasOwn(data, 'business_profile') ? {business_profile: data.business_profile} : {}),
        });
        setMessage('Download started.');
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof ApiError && (error.status === 401 || error.status === 403)
        ? 'Your session changed. Sign in again to download your records.'
        : 'Download incomplete. No partial file was saved. Try again or request a copy using the privacy form.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="card panel-card" aria-labelledby="personal-export-title">
    <h2 id="personal-export-title">Personal records</h2>
    <p>Download your saved personal drafts, client contacts, business profile, draft schedules and history, and privacy requests. Your file may contain private client information.</p>
    <div className="button-row">{user ? <button type="button" className="button secondary" disabled={!workspace || busy} onClick={() => void download()}>
      {busy ? 'Preparing download…' : 'Download personal records'}</button> : workspace &&
      <button type="button" className="button secondary" onClick={onSignIn}>Sign in to download</button>}
      {busy && <button type="button" className="button secondary" onClick={() => {
        pending.current?.abort(); setBusy(false); setMessage('Download cancelled.');
      }}>Cancel download</button>}
      {!inPrivacy && <button type="button" className="button secondary" disabled={busy} onClick={() => onOpen({view: 'settings', section: 'privacy'})}>Request additional data</button>}</div>
    <p role="status" className="field-hint">{message}</p>
  </section>;
}


/** Resets display and format preferences only. Drafts, business details and saved records are untouched. */
export function ResetPreferences() {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  return <div className="card panel-card">
    <p>Restore theme, text, density, formats, notifications and every other preference on this browser to its default. Your drafts, business details and saved records stay as they are.</p>
    <div><button type="button" className="button secondary" onClick={() => setConfirm(true)}>Reset preferences</button></div>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Reset preferences?" size="sm" description="Your drafts and records are not affected.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button primary" onClick={() => { resetPreferences(); setMessage('Preferences reset.'); setConfirm(false); }}>Reset</button>
      </div>
    </Dialog>
  </div>;
}

export function DataStorage({user, owner, onSignIn, onOpen, onClear}: {
  user: User | null; owner: string; onSignIn: () => void; onOpen: (route: Route) => void; onClear: () => void;
}) {
  const {capabilities,local} = useWorkspaceData();
  const paid = useSubscription();
  if(local)return <div className="panel-stack">
    <Block anchor="storage" title="Storage on this device" scope="device"><Storage owner={owner}/></Block>
    <Block anchor="export" title="Export"><DeviceExport owner={owner}/></Block>
    <Block anchor="clear" title="Clear records" scope="device"><ClearData onClear={onClear}/></Block>
  </div>;
  return <div className="panel-stack">
    <Block anchor="sync" title="Synchronization" scope="account">
      <Info rows={[
        ['Clients', user ? 'Saved to your private workspace' : 'Sign in to sync client records'],
        ['Drafts', !user ? 'Sign in to save private drafts' : capabilities?.complete_drafts_configured === true
          ? 'Use Save private draft to make a complete revision available from other devices'
          : 'Cloud copies currently keep currency, quantities and prices'],
        ['On this device', 'Your open draft, including unsaved edits'],
      ]}/>
    </Block>
    <Block anchor="offline" title="Offline availability">
      <Info rows={!paid ? [['On this device', 'Open draft and contacts'], ['Needs a connection', 'Sign-in, totals and PDF preparation']] : [['On this device', 'Your open draft and preferences'], ['Needs a connection', 'Totals, saved drafts, clients and templates']]}/>
    </Block>
    <Block anchor="storage" title="Storage on this device" scope="device"><Storage owner={owner}/></Block>
    <Block anchor="backup" title="Backup & restore"><DraftBackup onOpen={onOpen}/></Block>
    <Block anchor="export" title="Export"><DeviceExport owner={owner}/>{(user || paid) && <PersonalExport key={user?.id} user={user} onSignIn={onSignIn} onOpen={onOpen}/>}</Block>
    <Block anchor="reset" title="Reset preferences" scope="device"><ResetPreferences/></Block>
    <Block anchor="clear" title="Clear records" scope="device"><ClearData onClear={onClear}/></Block>
  </div>;
}
