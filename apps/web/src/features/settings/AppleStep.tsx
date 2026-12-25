import {useEffect, useState} from 'react';
import {ApiError, hasFields, isString} from '../../lib/api';
import {personalRequest} from '../../lib/personalRecords';
import {android} from '../../utils/android';
import {goToApple, takeAppleReturn} from './appleReturn';

const PATH = '/api/v1/account/deletion/apple';
type Answer = 'none' | 'confirming' | 'confirmed' | 'denied' | 'failed' | 'other-account';
const SAYS: Record<Exclude<Answer, 'none'>, string> = {
  confirming: 'Checking with Apple…',
  confirmed: 'Apple confirmed. We will remove Vayad from your Apple Account when we delete your account.',
  denied: 'You stopped before Apple confirmed. Try again, or remove Vayad there yourself after we delete your account.',
  failed: 'Apple didn’t confirm. Try again.',
  'other-account': 'That is another Apple Account. Use the one you sign in to Vayad with.',
};

async function confirm(owner: string, request: string, code: string): Promise<Answer> {
  try {
    await personalRequest(owner, PATH, 'POST', (value): value is {status: string} => hasFields(value, {status: status => status === 'confirmed'}),
      new AbortController().signal, {request_id: request, code, client: 'web'});
    return 'confirmed';
  } catch (error) {
    return error instanceof ApiError && error.status === 409 ? 'other-account' : 'failed';
  }
}

/** People who sign in with Apple also have Vayad in their Apple Account. Only Apple can say they want it gone. */
export function AppleStep({owner, request}: {owner: string; request: string}) {
  const [page, setPage] = useState<{status: 'checking' | 'off'} | {status: 'ready'; url: string}>({status: 'checking'});
  const [answer, setAnswer] = useState<Answer>('none');

  useEffect(() => {
    const back = takeAppleReturn(owner, request);
    if (back.kind === 'code') {
      setAnswer('confirming');
      void confirm(owner, request, back.code).then(setAnswer);
    } else if (back.kind !== 'none') setAnswer(back.kind);
  }, [owner, request]);

  useEffect(() => {
    // Apple’s page can't come back to the Android app.
    if (android) { setPage({status: 'off'}); return; }
    const controller = new AbortController();
    personalRequest(owner, PATH, 'GET', (value): value is {url: string} => hasFields(value, {url: isString}), controller.signal)
      .then(({url}) => setPage({status: 'ready', url}))
      .catch(() => { if (!controller.signal.aborted) setPage({status: 'off'}); });
    return () => controller.abort();
  }, [owner]);

  const start = () => {
    if (page.status !== 'ready') return;
    try { goToApple(page.url, owner, request); } catch { setPage({status: 'off'}); }
  };
  const settled = answer === 'confirming' || answer === 'confirmed';
  const byHand = page.status === 'off' && !settled;
  return <section className="card panel-card" aria-label="Your Apple Account">
    <h2>Your Apple Account</h2>
    {byHand ? <p>You sign in with Apple. After we email you that your account is deleted, open <a href="https://account.apple.com" target="_blank" rel="noopener noreferrer">your
      Apple Account</a>, choose Sign in with Apple and remove Vayad.</p>
      : answer === 'none' && <p>You sign in with Apple. Confirm with Apple now, and we remove Vayad from your Apple Account when we delete your account.</p>}
    <p role="status" className="request-message">{answer === 'none' || byHand ? '' : SAYS[answer]}</p>
    {!byHand && !settled && <div><button type="button" className="button secondary" disabled={page.status !== 'ready'} onClick={start}>Confirm with Apple</button></div>}
  </section>;
}
