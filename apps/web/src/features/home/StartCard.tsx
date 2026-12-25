import type {ReactNode} from 'react';
import {FoxChase} from '../../components/ui/FoxChase';

/** One clear way to begin, for someone with little or nothing here yet. */
export function StartCard({title = 'Your invoices, organised', children, action}: {title?: string; children: ReactNode; action: ReactNode}) {
  return <section className="card welcome" aria-labelledby="start-title">
    <div className="welcome-copy">
      <h2 id="start-title">{title}</h2>
      <p>{children}</p>
      <div className="button-row">{action}</div>
    </div>
    <FoxChase moment="setup"/>
  </section>;
}
