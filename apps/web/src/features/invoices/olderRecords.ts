import {isArrayOf, isObject, isString} from '../../lib/api';
import {currencyDigits, isDraftCurrency} from '../../lib/markets';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';
import type {SavedDraft} from '../account/privateWorkspace';

const MOST = 50;
const isItem = (digits: number) => (value: unknown): value is SavedDraft['items'][number] => isObject(value) &&
  isString(value.quantity) && /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/.test(value.quantity) && Number(value.quantity) > 0 &&
  isString(value.unit_price) && /^(0|[1-9]\d{0,6})(\.\d{1,4})?$/.test(value.unit_price) && (value.unit_price.split('.')[1]?.length ?? 0) <= digits;
const isRecord = (value: unknown): value is SavedDraft => isObject(value) && isUuid(value.id) && isString(value.created_at) && Number.isFinite(Date.parse(value.created_at)) &&
  isDraftCurrency(value.currency) && isArrayOf(value.items, isItem(currencyDigits(value.currency) ?? 0)) && value.items.length > 0 && value.items.length <= MOST;

/** The newest records without a whole invoice behind them. With `every`, all records, for when whole invoices are switched off. */
export async function readOlderRecords(owner: string, every: boolean, signal: AbortSignal): Promise<SavedDraft[]> {
  if (!workspace) throw new Error('Storage unavailable');
  const authorization = 'Bearer ' + await assertPersonalSession(owner, signal);
  const fields: string = 'id,created_at,currency,items,archive:invoice_draft_archive(draft_id)' + (every ? '' : ',document:invoice_draft_snapshots(draft_id)');
  const query = workspace.from('invoice_drafts').select(fields).eq('owner_id', owner).is('archive', null);
  if (!every) query.is('document', null);
  const {data, error} = await query.order('created_at', {ascending: false}).order('id', {ascending: false}).limit(MOST)
    .setHeader('Authorization', authorization).abortSignal(signal);
  await assertPersonalSession(owner, signal);
  if (error) throw error;
  const rows: unknown[] = data;
  return rows.filter(isRecord);
}
