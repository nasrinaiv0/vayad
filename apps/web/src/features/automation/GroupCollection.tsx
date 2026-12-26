import {useEffect, useState} from 'react';
import {ErrorState} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {useDeviceRecords} from '../../lib/deviceRecords';
import type {Draft} from '../../lib/draft';
import {usePlanRequest} from '../../lib/planRequest';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {collectionPath, memberships, message, type Membership, type Rule} from './collection';
import {OwnPlan} from './own/OwnPlan';
import {PlanEditor} from './PlanEditor';
import {planSession} from './planMemory';
import {isCollectionRule} from './ruleValidation';
import './automation.css';

/** A person's own reminders, or the plan of a business this account may build one for. Without an account it is a sample. */
export function GroupCollection({owner, onOpen, onOpenInvoice}: {owner: string | null; onOpen: (route: Route) => void; onOpenInvoice?: ((invoice: Draft) => void) | undefined}) {
  const request = usePlanRequest();
  const [template, setTemplate] = useState<Rule>();
  const [businesses, setBusinesses] = useState<Membership[]>([]);
  const [business, setBusiness] = useState('');
  const [error, setError] = useState('');
  const [access, setAccess] = useState('');
  const [attempt, retry] = useState(0);
  const {capabilities} = useWorkspaceData();
  useDeviceRecords(); // Clearing the records gives them a new version, and the map on screen starts again with it.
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
  const member = businesses.find(b => b.id === business && b.owner === owner);
  const noAccess = access && <ErrorState message={access} onRetry={() => retry(attempt + 1)}/>;
  if (owner && !member) return <>{noAccess}<OwnPlan key={planSession(owner) ?? owner} owner={owner} businesses={businesses} switchBusiness={setBusiness} onOpen={onOpen} onOpenInvoice={onOpenInvoice}/></>;
  if (error) return <ErrorState message={error} onRetry={() => retry(attempt + 1)}/>;
  if (!template) return <PanelSkeleton rows={5} label="Loading collection schedule"/>;
  return <>
    {noAccess}
    <PlanEditor key={member?.id ?? 'unassigned'} template={template} member={member} businesses={businesses} switchBusiness={setBusiness}
      sandbox={capabilities?.group_collection_sandbox_configured === true}/>
  </>;
}
