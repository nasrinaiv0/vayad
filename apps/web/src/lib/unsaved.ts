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

/** Whether anything this account typed still waits to be saved. When that can't be read, it may. */
export function hasUnsaved(owner: string): boolean {
  try { return localStorage.getItem(unsavedKey(owner)) !== null; } catch { return true; }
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

const isText = (value: unknown): string | null => typeof value === 'string' ? value : null;
export const NOT_SAVED = 'You haven’t saved this yet.';

/** One field with a Save button. `waiting` says that it opened with words from before. */
export function useUnsavedText(name: string, saved: string) {
  const {kept, keep, forget} = useUnsaved(name, isText);
  const [text, setText] = useState(kept ?? saved);
  const write = (next: string) => {
    setText(next);
    if (next === saved) forget(); else keep(next);
  };
  return {text, write, forget, waiting: kept !== null && kept !== saved};
}
