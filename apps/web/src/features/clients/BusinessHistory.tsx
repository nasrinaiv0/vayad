import {lazy, Suspense, useEffect, useState} from 'react';
import {History} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {memberships, type Membership} from '../automation/collection';

const BusinessActivity = lazy(() => import('../automation/WorkspaceControls').then(m => ({default: m.BusinessActivity})));

/** The collection history of a shared business. Someone who isn't in one never sees a link to it. */
export function BusinessHistory({owner}: {owner: string}) {
  const [businesses, setBusinesses] = useState<readonly Membership[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    memberships(owner, controller.signal).then(rows => { if (!controller.signal.aborted) setBusinesses(rows); })
      .catch(() => { /* The page is about the person's own clients, so this link just stays away. */ });
    return () => controller.abort();
  }, [owner]);
  if (!businesses.length) return null;
  return <>
    <button className="link-button client-history" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon as={History} size={16}/>Business collection history</button>
    {open && <Dialog open title="Business collection history" onClose={() => setOpen(false)}>
      <Suspense fallback={<p role="status">Opening history…</p>}><BusinessActivity workspaces={businesses}/></Suspense>
    </Dialog>}
  </>;
}
