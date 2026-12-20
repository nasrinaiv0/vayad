import {useEffect, useRef, useState} from 'react';
import {message} from './collection';

// One request at a time per control. Reads are aborted when the control unmounts or React
// Activity hides its tab. Writes are never aborted: the server may already have applied them, so
// the control stays busy until the answer arrives and then shows the real outcome.
type Operation = {controller: AbortController; write: boolean};
export function useOperation() {
  const current = useRef<Operation|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => {
    // Activity re-runs this when a hidden tab is shown again: an aborted read has ended, a write may still be running.
    if (!current.current) setBusy(false);
    return () => {
      if (current.current && !current.current.write) { current.current.controller.abort(); current.current=null; }
    };
  }, []);
  async function run(fn:(signal:AbortSignal)=>Promise<void>, kind:'read'|'write'='read') {
    if (current.current) return;
    const operation:Operation = {controller:new AbortController(), write:kind==='write'};
    current.current=operation;
    setBusy(true);
    setError('');
    try { await fn(operation.controller.signal); }
    catch(e) { if (!operation.controller.signal.aborted) setError(message(e)); }
    finally { if (current.current===operation) { current.current=null; setBusy(false); } }
  }
  return {busy,error,run};
}
