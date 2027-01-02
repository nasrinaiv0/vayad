import {useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ApiError, isObject} from '../../lib/api';
import {deviceRecordsFor, useDraft} from '../../lib/draft';
import {assertPersonalSession, collectPersonalRecords} from '../../lib/personalRecords';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {android} from '../../utils/android';
import {workspace} from '../../utils/supabase/client';
import {downloadJson, useExportGuard} from './dataFile';

export function DeviceExport({owner}: {owner: string}) {
  const {draft, saveState, assertDeviceSession} = useDraft();
  const [error, setError] = useState(false);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const guardExport = useExportGuard();

  async function save() {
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
  }

  return <section className="card panel-card" aria-labelledby="device-export-title">
    <h3 id="device-export-title">What is on this device</h3>
    <p>Your open invoice, contacts, chats, preferences and business details, with your bank details. It is for your records: Vayad can’t load this file back.</p>
    <div><button type="button" className="button secondary" disabled={saving} onClick={() => void save()}>Export device data</button></div>
    {message && <p className="field-hint" role="status">{message}</p>}
    {error && <p role="alert">{android ? 'Device data could not be read or saved. Check your session and destination.' : 'Device data could not be read.'}</p>}
  </section>;
}

/** Sections a newer database adds. An older one doesn't list them, and nothing is invented for it. */
const LATER_LISTS = ['recorded_payments', 'client_designs', 'client_details', 'archived_drafts', 'mailboxes', 'follow_ups', 'message_plans',
  'message_accounts', 'message_agreements', 'message_sends', 'ai_reports', 'terms_accepted', 'store_purchases'] as const;

/** The reply as a file, or null when it isn't a complete export. */
function exportFile(data: unknown): Record<string, unknown> | null {
  if (!isObject(data) || data.version !== 1 || typeof data.exported_at !== 'string' ||
    !Array.isArray(data.drafts) || !Array.isArray(data.clients) || !Array.isArray(data.recurring_drafts) ||
    !Array.isArray(data.recurring_runs) || !Array.isArray(data.privacy_requests) ||
    (data.business_profile != null && !isObject(data.business_profile))) return null;
  return {
    version: data.version, exported_at: data.exported_at, drafts: data.drafts, clients: data.clients,
    recurring_drafts: data.recurring_drafts, recurring_runs: data.recurring_runs, privacy_requests: data.privacy_requests,
    ...Object.fromEntries(LATER_LISTS.filter(key => Array.isArray(data[key])).map(key => [key, data[key]])),
    ...(typeof data.follow_ups_paused === 'boolean' ? {follow_ups_paused: data.follow_ups_paused} : {}),
    ...(isObject(data.plan) ? {plan: data.plan} : {}),
    ...(Object.hasOwn(data, 'business_profile') ? {business_profile: data.business_profile} : {}),
  };
}

export function PersonalExport({user, onSignIn, onOpen, inPrivacy = false}: {
  inPrivacy?: boolean; user: User | null; onSignIn: () => void; onOpen: (route: Route) => void;
}) {
  const {capabilities} = useWorkspaceData();
  const guardExport = useExportGuard();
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
      const verify = guardExport();
      const token = await assertPersonalSession(user.id, controller.signal);
      const {data, error} = await workspace.rpc('export_personal_records')
        .setHeader('Authorization', 'Bearer ' + token).abortSignal(controller.signal);
      await verify();
      if (error?.code === '54000') {
        if (capabilities?.draft_privacy_configured === true) {
          const records = await collectPersonalRecords(user.id, controller.signal);
          controller.signal.throwIfAborted();
          setMessage(await downloadJson('vayad-personal-records.json', records, verify));
        } else {
          setMessage('Your records are too large to download here. Email dpo@nasrinai.com and we will send you a copy.');
        }
        return;
      }
      const file = error ? null : exportFile(data);
      setMessage(file ? await downloadJson('vayad-personal-records.json', file, verify) : 'Could not download your personal records. Try again.');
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
    {inPrivacy ? <h2 id="personal-export-title">Get a copy of your data</h2> : <h3 id="personal-export-title">Personal records</h3>}
    <p>Everything saved to your account: invoices, clients, recorded payments, business details, schedules and requests. Keep the file private.</p>
    <div className="button-row">{user ? <button type="button" className="button secondary" disabled={!workspace || busy} onClick={() => void download()}>
      {busy ? 'Preparing download…' : 'Download personal records'}</button> : workspace &&
      <button type="button" className="button secondary" onClick={onSignIn}>Sign in to download</button>}
      {busy && <button type="button" className="button secondary" onClick={() => {
        pending.current?.abort(); setBusy(false); setMessage('Download canceled.');
      }}>Cancel download</button>}
      {!inPrivacy && <button type="button" className="button secondary" disabled={busy} onClick={() => onOpen({view: 'settings', section: 'privacy'})}>Ask for something else</button>}</div>
    <p role="status" className="field-hint">{message}</p>
  </section>;
}
