import {useCallback, useEffect, useRef, useState} from 'react';
import {ConsoleError, applyChange, readAccess, readConsole, type Change, type ConsoleData} from './consoleData';

export type ConsoleState =
  | {status: 'loading'}
  | {status: 'closed'}
  | {status: 'verify'}
  | {status: 'error'}
  | {status: 'ready'; data: ConsoleData};

const SEARCH_DELAY_MS = 250;

export function useConsole(owner: string) {
  const [state, setState] = useState<ConsoleState>({status: 'loading'});
  const [search, setSearch] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const opened = useRef(false);
  const reload = useCallback(() => setAttempt(n => n + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    const load = async () => {
      if (!opened.current) {
        const access = await readAccess(owner, signal);
        if (access !== 'open') return setState({status: access === 'verify' ? 'verify' : 'closed'});
        opened.current = true;
      }
      const data = await readConsole(owner, search.trim(), signal);
      if (!signal.aborted) setState({status: 'ready', data});
    };
    const timer = window.setTimeout(() => void load().catch((error: unknown) => {
      if (signal.aborted) return;
      opened.current = false;
      setState({status: error instanceof ConsoleError && error.kind === 'refused' ? 'closed' : 'error'});
    }), search ? SEARCH_DELAY_MS : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [owner, search, attempt]);

  /** Resolves true once saved. The page then reads the stored result again instead of assuming it. */
  const save = useCallback(async (change: Change, done: string): Promise<boolean> => {
    setBusy(true);
    setMessage('');
    try {
      await applyChange(owner, change);
      setMessage(done);
      return true;
    } catch (error) {
      setMessage(error instanceof ConsoleError ? error.message : 'Sign in again to use the console.');
      return error instanceof ConsoleError && error.kind === 'stale';
    } finally {
      setBusy(false);
      reload();
    }
  }, [owner, reload]);

  return {state, search, setSearch, retry: () => { setState({status: 'loading'}); reload(); }, busy, message, clearMessage: () => setMessage(''), save};
}

export type Save = ReturnType<typeof useConsole>['save'];
