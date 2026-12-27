import {useEffect, useState} from 'react';
import {findCutOffSave} from '../../lib/cloudDrafts';
import {useDraft} from '../../lib/draft';

/** An invoice that was still being saved when the app closed. The account may have it, and then it opens as the saved one. */
export function useCutOffSave(owner: string | null) {
  const {draft, follow} = useDraft();
  const [opened] = useState(draft);
  useEffect(() => {
    if (!owner || !opened.pendingSave) return undefined;
    const controller = new AbortController();
    findCutOffSave(owner, opened, controller.signal).then(found => {
      if (found && !controller.signal.aborted) follow(opened, found.draft, !found.changed);
    }).catch(() => { /* Not in the account, or out of reach. Saving again sends the same request. */ });
    return () => controller.abort();
  }, [owner, opened, follow]);
}
