import {useCallback, useLayoutEffect, useRef} from 'react';

/** The same function on every render, always running the latest version. For handlers of memoised parts, never during a render. */
export function useStable<Args extends unknown[]>(run: (...args: Args) => void): (...args: Args) => void {
  const latest = useRef(run);
  useLayoutEffect(() => { latest.current = run; });
  return useCallback((...args: Args) => latest.current(...args), []);
}
