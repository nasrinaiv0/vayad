import {Building2, ChevronDown} from 'lucide-react';
import {Badge, Icon} from '../../components/ui/primitives';
import type {Membership, Rule} from './collection';

/** The name of the plan, or the business it belongs to when the account has one. */
export function PlanTitle({rule, named, badge, tone = 'accent', onBadge, businesses, member, busy, onBusiness}: {
  rule: Rule; named: boolean; badge: string; tone?: 'accent' | 'positive' | 'warning' | 'neutral'; onBadge?: (() => void) | undefined; businesses: readonly Membership[]; member: Membership | undefined; busy: boolean; onBusiness: (id: string) => void;
}) {
  const many = businesses.length > 0;
  return <div className="flow-title">
    {many && <label className="field map-workspace">
      <Icon as={Building2} size={18}/>
      <select aria-label="Business workspace" value={member?.id ?? ''} disabled={busy} onChange={event => onBusiness(event.target.value)}>
        <option value="">Choose a business</option>
        {businesses.map(b => <option key={b.id} value={b.id}>{b.name}{b.manage ? '' : ' · Read only'}</option>)}
      </select>
    </label>}
    <h2 className={!many ? undefined : named ? 'map-name' : 'visually-hidden'}>{rule.name.trim() || 'Untitled workflow'}</h2>
    {badge && (onBadge ? <button type="button" className={`badge badge-${tone} plan-badge`} onClick={onBadge}>{badge}<Icon as={ChevronDown} size={13}/></button> : <Badge tone={tone}>{badge}</Badge>)}
  </div>;
}
