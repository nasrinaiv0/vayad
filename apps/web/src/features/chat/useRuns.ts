import {useCallback, useEffect, useRef, useState} from 'react';

export type Working = 'thinking' | 'designing';

/**
 * One request at a time for each chat. Closing the sheet or opening another chat lets it finish; Stop, or leaving
 * the account, ends it.
 */
export function useRuns() {
  const [working, setWorking] = useState<Readonly<Record<string, Working>>>({});
  const running = useRef(new Map<string, AbortController>());
  const here = useRef(false);
  useEffect(() => {
    const active = running.current;
    here.current = true;
    // React's development mode leaves and comes back at once, which must not end a request that just started.
    return () => { here.current = false; queueMicrotask(() => { if (!here.current) { active.forEach(one => one.abort()); active.clear(); } }); };
  }, []);

  const run = useCallback(async (key: string, kind: Working, work: (signal: AbortSignal) => Promise<void>) => {
    if (running.current.has(key)) return;
    const controller = new AbortController();
    running.current.set(key, controller);
    setWorking(all => ({...all, [key]: kind}));
    try { await work(controller.signal); } finally {
      if (running.current.get(key) === controller) {
        running.current.delete(key);
        setWorking(({[key]: _done, ...rest}) => rest);
      }
    }
  }, []);

  const stop = useCallback((key: string) => {
    running.current.get(key)?.abort();
    running.current.delete(key);
    setWorking(({[key]: _stopped, ...rest}) => rest);
  }, []);
  return {working, run, stop};
}
export type Runs = ReturnType<typeof useRuns>;
