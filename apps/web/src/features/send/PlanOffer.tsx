import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {PlanSheet, type PlannedEstimate} from './PlanSheet';
import type {Channel, Reach} from './links';

/** Asked once, after the person said they sent the invoice. "Not now" is as easy as yes, and the client's page keeps the button. */
export function PlanOffer({owner, estimate, client, to, preferred, onClose}: {
  owner: string; estimate: PlannedEstimate; client: string; to: Reach; preferred: Channel | ''; onClose: () => void;
}) {
  const [planning, setPlanning] = useState(false);
  if (planning) return <PlanSheet owner={owner} estimates={[estimate]} client={client} to={to} preferred={preferred} onClose={onClose}/>;
  return <Dialog open size="sm" title="Start reminders?" onClose={onClose}
    description="Vayad can have a message ready on the days you choose, until it’s paid. You send each one yourself."
    footer={<div className="button-row stretch"><button type="button" className="button secondary" onClick={onClose}>Not now</button>
      <button type="button" className="button primary" data-autofocus onClick={() => setPlanning(true)}>Start reminders</button></div>}><></></Dialog>;
}
