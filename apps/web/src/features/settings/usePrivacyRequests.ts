import {useCallback, useEffect, useState} from 'react';
import {cancelRequest, readRequests, sendRequest, type PrivacyRecord, type RequestKind} from './privacyRequestData';

const SENT = {
  sent: 'We have your request.',
  already_open: 'You already have an open request of this kind.',
  refused: 'Your request wasn’t sent. Sign in again, then try once more.',
};

export type PrivacyState = {status: 'loading'} | {status: 'failed'} | {status: 'ready'; record: PrivacyRecord};

/** The page shows only what the server stored: after each change it reads the requests again. */
export function usePrivacyRequests(owner: string) {
  const [state, setState] = useState<PrivacyState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    readRequests(owner, controller.signal)
      .then(record => setState({status: 'ready', record}))
      .catch(() => { if (!controller.signal.aborted) setState({status: 'failed'}); });
    return () => controller.abort();
  }, [owner, attempt]);

  const change = useCallback(async (act: () => Promise<string>) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await act();
      const record = await readRequests(owner, new AbortController().signal);
      setState({status: 'ready', record});
      setMessage(result);
    } catch {
      setMessage('We couldn’t reach Vayad. Check the status here before you try again.');
      setAttempt(n => n + 1);
    } finally {
      setBusy(false);
    }
  }, [owner]);

  return {
    state, busy, message,
    retry: () => { setState({status: 'loading'}); setAttempt(n => n + 1); },
    send: (kind: RequestKind) => change(async () => SENT[await sendRequest(owner, kind)]),
    cancel: (id: string) => change(async () => await cancelRequest(owner, id)
      ? 'Your request is cancelled.' : 'It can’t be cancelled any more. A person has started on it.'),
  };
}
export type PrivacyActions = ReturnType<typeof usePrivacyRequests>;
