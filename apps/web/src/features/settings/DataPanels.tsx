import {android, saveAndroidJson} from '../../utils/android';
import {useSubscription} from '../../lib/entitlement';
import {useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {FilePicker} from '../../components/ui/FilePicker';
import {ApiError, isObject} from '../../lib/api';
import {deviceRecordsFor, parseDraft, useDraft, type Draft} from '../../lib/draft';
import {assertPersonalSession, collectPersonalRecords} from '../../lib/personalRecords';
import {PREFERENCE_DEFAULTS, resetPreferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {workspace} from '../../utils/supabase/client';
import {Block, Info} from './SettingsParts';

export function Storage({owner}: {owner: string}) {
  const {local}=useWorkspaceData();
  let records: string[];
  try {
    records = Object.values(deviceRecordsFor(owner));
  } catch {
    return <p className="card panel-card">Allow storage in your browser to check what’s saved.</p>;
  }
  const bytes = records.reduce((n, value) => n + value.length * 2, 0);
  const note = local ? 'This browser holds the local draft and contacts. Signing in does not move or delete them.' : 'Only records for this workspace are shown. Drafts, contacts and bank information are removed when you sign out. Preferences stay.';
  return <Info rows={[['Items stored', String(records.length)], ['Approximate size', bytes < 1024 ? 'Less than 1 KB' : Math.round(bytes / 1024).toLocaleString() + ' KB'], ['Contents', 'Preferences, draft, contacts and business details']]} note={note}/>;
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
          const cleared = clearDeviceDraft(PREFERENCE_DEFAULTS);
          if (cleared) {
            resetPreferences();
            onClear();
            forgetOnDevice();
          }
          setMessage(cleared ? 'Device draft cleared and preferences reset.' : 'This browser couldn’t clear all data. Keep your device private. Allow storage or remove Vayad site data in your browser settings.');
          setConfirm(false);
        }}>Clear</button>
      </div>
    </Dialog>
  </div>;
}

export function DraftBackup({onOpen}: {onOpen: (route: Route) => void}) {
  const {draft, replace} = useDraft();
  const guardExport = useExportGuard();
  const [pending, setPending] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  async function download() {
    const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = draft;
    try {
      setMessage(await downloadJson('vayad-draft-backup.json', {format: 'vayad-draft', version: 1, draft: portable}, guardExport()));
    } catch {
      setMessage('Could not save this draft. Check your session and destination.');
    }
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
    <p>Save or restore the open draft. Backups may include client details and amounts.</p>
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

// A system picker can outlive its originating route or account. The bridge
// receives bytes only after checking the session again when the picker returns.
function useExportGuard() {
  const {owner} = useWorkspaceData();
  const {assertDeviceSession} = useDraft();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    return () => controller.abort();
  }, [owner]);
  return () => {
    // Bind to the initiating account and route before leaving for the system picker.
    const signal = active.current?.signal;
    return async () => {
      if (!signal) throw new Error('Export closed.');
      signal.throwIfAborted();
      if (owner) await assertPersonalSession(owner, signal);
      assertDeviceSession();
    };
  };
}

async function downloadJson(filename: string, value: unknown, verify: () => Promise<void>) {
  if (android) return saveAndroidJson(filename, JSON.stringify(value), verify);
  await verify();
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'Download started.';
}

export function DeviceExport({owner}: {owner: string}) {
  const {draft, saveState, assertDeviceSession} = useDraft();
  const [error, setError] = useState(false);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const guardExport = useExportGuard();
  return <section className="card panel-card" aria-labelledby="device-export-title"><h2 id="device-export-title">This device</h2>
    <p>Includes preferences, your draft, contacts and business details, including saved bank information. Keep this file private.</p>
    <div><button type="button" className="button secondary" disabled={saving} onClick={async () => {
      setSaving(true);
      setMessage('');
      setError(false);
      try {
        // Edits can still be debouncing or the last save may have hit
        // quota. Export the open version only while this session is valid.
        assertDeviceSession();
        const data = deviceRecordsFor(owner, saveState === 'saving' || saveState === 'unavailable' ? draft : undefined);
        assertDeviceSession();
        setMessage(await downloadJson('vayad-device-export.json', {exported_at: new Date().toISOString(), data}, guardExport()));
      } catch {
        setError(true);
      } finally {
        setSaving(false);
      }
    }}>Export device data</button></div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{android ? 'Device data could not be read or saved. Check your session and destination.' : 'Device data could not be read.'}</p>}</section>;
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
      const verify = async () => { await assertPersonalSession(user.id, controller.signal); };
      const {data, error} = await workspace.rpc('export_personal_records')
        .setHeader('Authorization', 'Bearer ' + token).abortSignal(controller.signal);
      await assertPersonalSession(user.id, controller.signal);
      if (error?.code === '54000') {
        if (capabilities?.draft_privacy_configured === true) {
          const records = await collectPersonalRecords(user.id, controller.signal);
          controller.signal.throwIfAborted();
          setMessage(await downloadJson('vayad-personal-records.json', records, verify));
        } else {
          setMessage('Your records exceed the direct download limit. Use the privacy request form to ask for an export.');
        }
      } else if (error || !isObject(data) || data.version !== 1 || typeof data.exported_at !== 'string' ||
          !Array.isArray(data.drafts) || !Array.isArray(data.clients) || !Array.isArray(data.recurring_drafts) ||
          !Array.isArray(data.recurring_runs) || !Array.isArray(data.privacy_requests) ||
          (data.business_profile != null && !isObject(data.business_profile))) {
        setMessage('Could not download your personal records. Try again.');
      } else {
        setMessage(await downloadJson('vayad-personal-records.json', {
          version: data.version, exported_at: data.exported_at, drafts: data.drafts, clients: data.clients,
          recurring_drafts: data.recurring_drafts, recurring_runs: data.recurring_runs, privacy_requests: data.privacy_requests,
          ...(Object.hasOwn(data, 'business_profile') ? {business_profile: data.business_profile} : {}),
        }, verify));
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof ApiError && (error.status === 401 || error.status === 403)
        ? 'Your session changed. Sign in again to download your records.'
        : android ? 'Could not finish saving. Check the destination or request a copy using the privacy form.' : 'Download incomplete. No partial file was saved. Try again or request a copy using the privacy form.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="card panel-card" aria-labelledby="personal-export-title">
    <h2 id="personal-export-title">Personal records</h2>
    <p>Includes saved drafts, clients, business details, schedules, history and privacy requests. Keep this file private.</p>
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
    <p>Restore this browser’s defaults. Your drafts and records stay saved.</p>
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
  return <div className="panel-stack">
    <Block anchor="export" title="Export">
      <DeviceExport owner={owner}/>
      {!local && user && <PersonalExport key={user.id} user={user} onSignIn={onSignIn} onOpen={onOpen}/>}
    </Block>
    <Block anchor="backup" title="Backup & restore"><DraftBackup onOpen={onOpen}/></Block>
    <Block anchor="storage" title="Storage on this device"><Storage owner={owner}/></Block>
    <Block anchor="sync" title="Synchronization" scope="account">
      {user ? <Info rows={[
        ['Clients', 'Saved in your private workspace'],
        ['Drafts', capabilities?.complete_drafts_configured === true
          ? 'Save a private draft to open it on another device.'
          : 'Cloud copies keep currency, quantities and prices only.'],
      ]}/> : <p className="card panel-card">Sign in to save private drafts and contacts across devices.</p>}
    </Block>
    <Block anchor="offline" title="Offline availability">
      <p className="card panel-card">{local
        ? 'Your local draft and contacts stay in this browser. Reopening Vayad may require a connection.'
        : paid ? 'Your open draft stays on this device. Connect for totals, saved drafts, clients and templates.'
          : 'Your draft and contacts stay on this device until logout. Connect for totals and PDFs.'}</p>
    </Block>
    <Block anchor="reset" title="Reset preferences"><ResetPreferences/></Block>
    <Block anchor="clear" title="Clear records"><ClearData onClear={onClear}/></Block>
  </div>;
}
