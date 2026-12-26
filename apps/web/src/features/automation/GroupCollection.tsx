import {useEffect, useState} from 'react';
import {ErrorState} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {usePlanRequest} from '../../lib/planRequest';
import {useWorkspaceData} from '../../lib/workspace';
import {collectionPath, memberships, message, type Membership, type Rule} from './collection';
import {PlanEditor} from './PlanEditor';
import {isCollectionRule} from './ruleValidation';
import './automation.css';

/** Opens the service's own plan, and the businesses this account may build one for. */
export function GroupCollection({owner}: {owner: string | null}) {
  const request = usePlanRequest();
  const [template, setTemplate] = useState<Rule>();
  const [businesses, setBusinesses] = useState<Membership[]>([]);
  const [business, setBusiness] = useState('');
  const [error, setError] = useState('');
  const [access, setAccess] = useState('');
  const [attempt, retry] = useState(0);
  const {capabilities} = useWorkspaceData();
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setError(''); setAccess('');
    request(collectionPath + '/template', isCollectionRule, signal).then(rule => { if (!signal.aborted) setTemplate(rule); })
      .catch(() => { if (!signal.aborted) setError('Could not load the collection schedule.'); });
    if (owner) void memberships(owner, signal).then(rows => { if (!signal.aborted) setBusinesses(rows); })
      .catch(e => { if (!signal.aborted) setAccess(message(e)); });
    return () => controller.abort();
  }, [owner, attempt, request]);
  if (error) return <ErrorState message={error} onRetry={() => retry(attempt + 1)}/>;
  if (!template) return <PanelSkeleton rows={5} label="Loading collection schedule"/>;
  const member = businesses.find(b => b.id === business && b.owner === owner);
  return <>
    {access && <ErrorState message={access} onRetry={() => retry(attempt + 1)}/>}
    <PlanEditor key={member?.id ?? 'unassigned'} template={template} member={member} businesses={businesses} switchBusiness={setBusiness}
      sandbox={capabilities?.group_collection_sandbox_configured === true}/>
  </>;
}
