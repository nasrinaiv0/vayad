import {getJson, postJson, type Guard} from './api';
import {personalRequest} from './personalRecords';
import {fixtureWorkspace} from '../utils/supabase/client';
import {useWorkspaceData} from './workspace';
import {useCallback} from 'react';

/** Authenticate both plans with the owner of this workspace. The service authorizes each operation. */
export function usePlanRequest() {
  const {owner,local} = useWorkspaceData();
  return useCallback(<T>(path:string, guard:Guard<T>, signal:AbortSignal, body?:unknown) => {
    if (local) return Promise.reject(new Error('This feature requires an account.'));
    if (fixtureWorkspace) return body === undefined ? getJson(path,guard,signal) : postJson(path,body,guard,signal);
    if (!owner) return Promise.reject(new Error('Sign in to use this feature.'));
    return personalRequest(owner,path,body === undefined ? 'GET' : 'POST',guard,signal,body);
  }, [owner,local]);
}
