/** Feature, Free, Premium. A dash means the plan doesn't include it. */
const ROWS: readonly (readonly [string, string, string])[] = [
  ['Accounts per device', '1', 'Up to 3'],
  ['Invoice PDF', 'Download', 'Download & share'],
  ['Invoice designs', 'Standard', 'Standard & Premium'],
  ['Customize your template', '—', 'Included'],
  ['Payment methods and QR codes', '—', 'Up to 3'],
  ['Storage', 'Device only', 'Device & cloud'],
  ['Automation', '—', 'Reminders & repeats'],
  ['Aries AI', '—', 'Included'],
  ['Business profile', '—', 'Included'],
  ['Invoice archive', '—', 'Included'],
  ['Help Center', 'Guides', 'Guides'],
  ['Personalized support', '—', 'Email support'],
];

export function PlanComparison({period}: {period: string}) {
  return <section aria-labelledby="compare-title" className="plan-comparison">
    <h2 id="compare-title">Compare plans</h2>
    <table aria-labelledby="compare-title">
      <thead><tr><th scope="col">Features</th><th scope="col">Free</th>
        <th scope="col" aria-live="polite">Premium<small key={period}>{period}</small></th></tr></thead>
      <tbody>{ROWS.map(([feature, free, paid]) => <tr key={feature}><th scope="row">{feature}</th>
        <td>{free === '—' ? <><span aria-hidden="true">—</span><span className="visually-hidden">Not included</span></> : free}</td><td>{paid}</td></tr>)}</tbody>
    </table>
  </section>;
}
