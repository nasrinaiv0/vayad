import {useCallback, useState} from 'react';
import {isObject} from './api';
import {unsavedKey, useDeviceRecords} from './deviceRecords';
import {useDraft} from './draft';

function readAll(owner: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(unsavedKey(owner)) ?? 'null');
    return isObject(value) ? value : {};
  } catch { return {}; }
}

/**
 * What a person typed on a page that has its own Save. It waits on this device, so leaving the page or a reload
 * loses nothing. `forget` belongs after saving, and where the person says they don't want it.
 */
export function useUnsaved<T>(name: string, parse: (value: unknown) => T | null) {
  const {owner} = useDraft();
  const {assertCurrent} = useDeviceRecords();
  const [kept] = useState(() => parse(readAll(owner)[name]));
  const write = useCallback((value?: T) => {
    try {
      assertCurrent();
      const {[name]: _before, ...others} = readAll(owner);
      const all = value === undefined ? others : {...others, [name]: value};
      if (Object.keys(all).length) localStorage.setItem(unsavedKey(owner), JSON.stringify(all));
      else localStorage.removeItem(unsavedKey(owner));
    } catch { /* No room on this device. The words stay on the page while it is open. */ }
  }, [assertCurrent, owner, name]);
  const forget = useCallback(() => write(), [write]);
  return {kept, keep: write, forget};
}

/** For a page with one text. */
export const keptText = (value: unknown): string | null => typeof value === 'string' ? value : null;
