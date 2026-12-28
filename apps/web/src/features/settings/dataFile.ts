import {accountStatus} from '../account/recovery';
import {fixtureWorkspace} from '../../utils/supabase/client';
import {useEffect, useRef} from 'react';
import {useDraft} from '../../lib/draft';
import {assertPersonalSession} from '../../lib/personalRecords';
import {useWorkspaceData} from '../../lib/workspace';
import {android, saveAndroidJson} from '../../utils/android';

// A system picker can outlive its originating route or account. The bridge
// receives bytes only after checking the session again when the picker returns.
export function useExportGuard() {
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
      if (owner) {
        const token = await assertPersonalSession(owner, signal);
        if (!fixtureWorkspace && (await accountStatus(token)).status !== 'active') throw new Error('Export closed.');
        await assertPersonalSession(owner, signal);
      }
      assertDeviceSession();
    };
  };
}

export async function downloadJson(filename: string, value: unknown, verify: () => Promise<void>) {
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
