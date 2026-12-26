import type {ReactNode} from 'react';
import {ChevronRight} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import '../automation/collectionMap.css';
import './plan.css';

export interface TimelineItem {
  key: string; dot: ReactNode; title: string; detail: string;
  tone?: 'done' | 'next';
  /** Opens the day. Without it the row only says how it went. */
  onOpen?: () => void;
}

/** The days of a plan, drawn like the list of an automation. */
export function PlanTimeline({label, items}: {label: string; items: readonly TimelineItem[]}) {
  return <div className="plan-list send-plan"><ol aria-label={label}>{items.map(({key, dot, title, detail, tone, onOpen}) => {
    const words = <><span className="plan-dot" data-tone={tone}>{dot}</span><span><strong>{title}</strong><small>{detail}</small></span></>;
    return <li key={key}><div className="plan-item">
      {onOpen ? <button type="button" className="plan-row" onClick={onOpen}>{words}<Icon as={ChevronRight} size={17}/></button> : <div className="plan-row">{words}</div>}
    </div></li>;
  })}</ol></div>;
}
