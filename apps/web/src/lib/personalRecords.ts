import type {components} from '../schema';
import {validSession, workspace} from '../utils/supabase/client';
import {ApiError, isObject, privateJson, type Guard} from './api';

export async function assertPersonalSession(owner: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const session = await workspace?.auth.getSession();
  signal.throwIfAborted();
  const current = session?.data.session;
  if (session?.error || !validSession(current,owner)) {
    throw new ApiError('Sign in again to access your personal workspace.', 401);
  }
  return current.access_token;
}

export async function personalRequest<T>(owner: string, path: string, method: 'GET' | 'POST' | 'DELETE',
  guard: Guard<T>, signal: AbortSignal, body?: unknown): Promise<T> {
  const token = await assertPersonalSession(owner, signal);
  const value = await privateJson(path, token, method, guard, signal, body).catch(async (error:unknown) => {
    // A refresh can finish while the previous plan read is in flight. Recheck
    // once under the new grant. Never replay writes or cross an owner change.
    if (method === 'GET' && error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      const latest = await assertPersonalSession(owner, signal);
      if (latest !== token) return privateJson(path, latest, method, guard, signal, body);
    }
    throw error;
  });
  await assertPersonalSession(owner, signal);
  return value;
}

export const isUuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

type Page = components['schemas']['PersonalRecordsPage'];
/** Every part of the direct download. The list is a record, so a part the server adds can't be forgotten here. */
const sections = Object.keys({
  drafts: 0, clients: 0, recurring_drafts: 0, recurring_runs: 0, privacy_requests: 0, business_profile: 0, recorded_payments: 0,
  client_designs: 0, client_details: 0, archived_drafts: 0, mailboxes: 0, follow_ups: 0, message_plans: 0,
  message_accounts: 0, message_agreements: 0, message_sends: 0, ai_reports: 0, terms_accepted: 0, account: 0,
} satisfies Record<Page['section'], 0>) as Page['section'][];

export async function collectPersonalRecords(owner: string, signal: AbortSignal) {
  const records: Record<string, unknown> = {};
  let bytes = 0;
  for (const section of sections) {
    const rows: Page['records'] = [];
    let cursor: string | null = null;
    do {
      const page: Page = await personalRequest(owner,
        '/api/v1/personal/records/' + section + (cursor ? '?after=' + encodeURIComponent(cursor) : ''), 'GET',
        (value): value is Page => isObject(value) && value.version === 2 && value.section === section &&
          Array.isArray(value.records) && value.records.length <= 5 &&
          value.records.every(record => isObject(record) && record.section === section) &&
          (value.next_after === null || (isUuid(value.next_after) && (!cursor || value.next_after > cursor) && value.records.length > 0)),
        signal);
      bytes += new Blob([JSON.stringify(page.records)]).size;
      if (bytes > 64 * 1024 * 1024) throw new ApiError('Use the privacy request form for a larger export.', 413);
      rows.push(...page.records);
      cursor = page.next_after;
    } while (cursor);
    // The later parts wrap each record, so both downloads hold the same thing under the same name.
    const parts = rows.map(row => 'record' in row ? row.record : row);
    if (section === 'account') Object.assign(records, parts[0]);
    else records[section] = parts;
  }
  return {version: 2, exported_at: new Date().toISOString(), ...records};
}
