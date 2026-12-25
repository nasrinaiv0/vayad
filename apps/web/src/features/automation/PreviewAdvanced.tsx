import {ChevronDown} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {instantParts} from '../../lib/format';
import type {Forecast} from './forecast';

/** For the few who need them: the moment of approval, and every time as the server keeps it. */
export function PreviewAdvanced({approval, setApproval, forecast, zone}: {
  approval: string; setApproval: (value: string) => void; forecast: Forecast | undefined; zone: string;
}) {
  return <details className="preview-advanced">
    <summary>Advanced<Icon as={ChevronDown} size={17}/></summary>
    <div className="date-rows"><label><span>Approval time <small>(UTC)</small></span>
      <input type="datetime-local" value={approval} onChange={event => event.target.value && setApproval(event.target.value.slice(0, 16))}/></label></div>
    {forecast && <dl className="utc-times">{forecast.occurrences.map(({step_index, step_name, local, utc}) => {
      const day = utc.slice(0, 10);
      // The day is said only when it differs from the local one; screen readers always hear it in full.
      const sameDay = day === instantParts(local, zone).date;
      return <div key={step_index}><dt>{step_name}</dt><dd><span className={sameDay ? 'visually-hidden' : undefined}>{day} </span>{utc.slice(11, 16)} UTC</dd></div>;
    })}</dl>}
  </details>;
}
