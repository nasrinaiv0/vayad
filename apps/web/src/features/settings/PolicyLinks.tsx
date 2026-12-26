import {lazy, Suspense, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {LoadBoundary} from '../../components/ui/LoadBoundary';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {POLICIES, type PolicyId} from './policyNames';
import './policies.css';

// The full texts are long. Almost nobody opens them on the first screen, so they are fetched when someone does.
const Policy = lazy(() => import('./Policies').then(module => ({default: module.Policy})));

/** Open the same versioned document without leaving the sign-in or code step. */
export function PolicyLinks({compact = false}: {compact?: boolean}) {
  const [selected, select] = useState<PolicyId | null>(null);
  const open = POLICIES.find(policy => policy.id === selected);
  return <>
    <nav className="policy-links" aria-label="Legal">
      {POLICIES.filter(policy => !compact || policy.id !== 'retention').map(policy =>
        <button key={policy.id} type="button" aria-haspopup="dialog" onClick={() => select(policy.id)}>{policy.title}</button>)}
    </nav>
    {open && <LoadBoundary area="policy" kind="dialog" onClose={() => select(null)}
      instead={<a className="button secondary" href={open.page} target="_blank" rel="noopener">Read it on the website</a>}>
      <Dialog open title={open.title} onClose={() => select(null)} size="lg">
        <Suspense fallback={<PanelSkeleton label="Opening" rows={6}/>}><Policy id={open.id} onSelect={select}/></Suspense>
      </Dialog>
    </LoadBoundary>}
  </>;
}
