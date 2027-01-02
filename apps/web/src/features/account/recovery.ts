import {createContext} from 'react';
import {isObject} from '../../lib/api';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';

export const SchedulingReady = createContext(false);
export type Suspended = {status:'pending'|'processing'; request:string; deadline:string; canReactivate:boolean};
type Status = {status:'active';ready:boolean} | Suspended;

export async function accountStatus(token:string):Promise<Status> {
  if (!workspace) throw new Error('Account unavailable');
  const {data, error} = await workspace.rpc('account_deletion_status').setHeader('Authorization','Bearer '+token)
    .abortSignal(AbortSignal.timeout(10000));
  if (!error && isObject(data) && typeof data.ready === 'boolean' && typeof data.can_reactivate === 'boolean') {
    if (data.status === 'active' && data.request_id === null && data.delete_at === null && !data.can_reactivate)
      return {status:'active',ready:data.ready};
    if ((data.status === 'pending' || data.status === 'processing') && isUuid(data.request_id) &&
        typeof data.delete_at === 'string' && data.delete_at.endsWith('Z') && Number.isFinite(Date.parse(data.delete_at)))
      return {status:data.status,request:data.request_id,deadline:data.delete_at,canReactivate:data.status === 'pending' && data.can_reactivate};
  }
  throw new Error('Account status unavailable');
}

/** Always reread the authoritative state, even after a lost reply. A different login must stay open. */
export async function changeDeletion(owner:string, request?:string) {
  const signal = AbortSignal.timeout(15000);
  const token = await assertPersonalSession(owner,signal);
  if (!workspace) throw new Error('Account unavailable');
  const query = request ? workspace.rpc('reactivate_account',{p_request:request}) : workspace.rpc('schedule_account_deletion');
  const {data,error} = await query.setHeader('Authorization','Bearer '+token).abortSignal(signal);
  if (token !== await assertPersonalSession(owner,new AbortController().signal)) return;
  if (error || (request ? data !== true : !isObject(data) || data.status !== 'pending')) {
    const status = await accountStatus(token).catch(()=>null);
    if (token !== await assertPersonalSession(owner,new AbortController().signal)) return;
    if (status && (request ? status.status === 'pending' && status.canReactivate : status.status === 'active'))
      throw new Error('Change unavailable');
  }
  location.reload();
}
