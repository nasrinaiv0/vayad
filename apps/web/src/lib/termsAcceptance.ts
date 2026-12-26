/* Which version of the terms a person agreed to by signing in. Only recorded for someone who saw the sentence that says so. */
import {android} from '../utils/android';
import {workspace} from '../utils/supabase/client';
import {assertPersonalSession} from './personalRecords';

const SHOWN = 'vayad.terms.shown';

/** Call this when the sign-in form shows the sentence. The person may leave for Apple, Google or their email and come back. */
export function termsWereShown(): void {
  try { localStorage.setItem(SHOWN, '1'); } catch { /* storage unavailable: nothing is recorded */ }
}

let storing = false;

/** Once, after the first verified sign-in. When it can't be stored now, the next start tries again. */
export async function recordTerms(owner: string): Promise<void> {
  if (storing) return;
  storing = true;
  try {
    if (!workspace || !localStorage.getItem(SHOWN)) return;
    const {default: documents} = await import('../../../../contracts/policies/documents.json');
    const token = await assertPersonalSession(owner, new AbortController().signal);
    const {error} = await workspace.rpc('accept_terms', {p_version: documents['terms-of-service'].version, p_platform: android ? 'android' : 'web'})
      .setHeader('Authorization', 'Bearer ' + token);
    if (!error) localStorage.removeItem(SHOWN);
  } catch { /* offline, or no longer signed in */
  } finally { storing = false; }
}
