import {useEffect, useRef, useState} from 'react';
import {documents, ReadingTitle, ReadingBody} from '../../components/ui/Reading';
import {Dialog} from '../../components/ui/Dialog';
import './policies.css';
import {Glide} from '../../components/ui/Glide';
import {Badge, ErrorState} from '../../components/ui/primitives';
import {getJson, isArrayOf, isObject} from '../../lib/api';
import type {components} from '../../schema';
import {PanelSkeleton} from '../../components/ui/Skeletons';

export type PolicyId = 'terms-of-service' | 'privacy-policy' | 'retention';
type Market = components['schemas']['MarketReview'];

function isMarket(value: unknown): value is Market {
  return isObject(value) && value.region === 'PH' && value.name === 'Philippines' && value.stage === 'under-review' &&
    value.tax_issuance === false && value.payment_collection === false;
}

function useContent<T>(url: string, guard: (value: unknown) => value is T) {
  const [state, setState] = useState<{data?: T; failed?: true}>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({});
    getJson(url, guard, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({data}); })
      .catch(() => { if (!controller.signal.aborted) setState({failed: true}); });
    return () => controller.abort();
  }, [url, guard, attempt]);
  return {state, retry: () => setAttempt(n => n + 1)};
}

const isMarkets = (value: unknown): value is Market[] => isArrayOf(value, isMarket);

export function Markets() {
  const {state, retry} = useContent('/api/v1/settings/markets', isMarkets);
  if (state.failed) return <ErrorState message="Regional availability could not be verified." onRetry={retry}/>;
  if (!state.data) return <PanelSkeleton label="Checking regional availability" rows={3}/>;
  return <div className="panel-stack">{state.data.map(market => <section key={market.region} className="card panel-card">
    <h2>{market.name}</h2><div><Badge>Under review</Badge></div>
    <dl className="facts"><div><dt>Tax invoice issuance</dt><dd>Unavailable</dd></div>
      <div><dt>Payment collection</dt><dd>Unavailable</dd></div></dl>
  </section>)}<p className="fine-print">Drafts are available for review. Tax issuance and payment collection require market approval.</p></div>;
}

const labels = {'terms-of-service': 'Terms', 'privacy-policy': 'Privacy', retention: 'Retention'} as const;
const ids = Object.keys(labels) as PolicyId[];

/** Use the same bundled copy as the public pages. Opening a policy never needs a session or an API. */
export function Policy({id, onSelect}: {id: PolicyId; onSelect: (next: PolicyId) => void}) {
  const indexTitle = useRef<HTMLElement>(null);
  const doc = documents[id];
  return <article className="reader policy-reader" aria-label={doc.title}>
    <ReadingTitle title={doc.title} version={doc.version}/>
    <nav className="reader-tabs" aria-label="Policy documents">
      {ids.map(next => <button key={next} type="button" aria-current={id===next?'page':undefined}
        onClick={event => {
          if (next === id) return;
          event.currentTarget.closest('.settings-scroll, .sheet-content')?.scrollTo(0, 0);
          onSelect(next);
        }}>{labels[next]}</button>)}
      <Glide to="chosen"/>
    </nav>
    <details className="reader-index policy-index" key={id}><summary ref={indexTitle}>On this page</summary>
      {doc.sections.map((section, index) => <button type="button" key={index} onClick={() => {
        const heading = document.getElementById(id + '-section-' + index);
        heading?.focus({preventScroll: true});
        heading?.scrollIntoView({block: 'start'});
      }}>{section.heading}</button>)}
    </details>
    {doc.sections.map((section,index) => <section className="reader-card" key={section.heading}>
      <h2 id={id + '-section-' + index} tabIndex={-1}><span className="reader-number" aria-hidden="true">{index+1}.</span> {section.heading}</h2>
      <ReadingBody body={section.body}/>
    </section>)}
    <div className="reader-end">
      <p>Version {doc.version}</p>
      <a href="/delete-account">Account deletion</a>
      <button type="button" onClick={() => {
        indexTitle.current?.focus({preventScroll: true});
        indexTitle.current?.scrollIntoView({block: 'start'});
      }}>Back to contents</button>
    </div>
  </article>;
}

/** Open the same versioned document without leaving the sign-in or code step. */
export function PolicyLinks({compact = false}: {compact?: boolean}) {
  const [selected, select] = useState<PolicyId | null>(null);
  return <>
    <nav className="policy-links" aria-label="Legal">
      {ids.filter(id => !compact || id !== 'retention').map(id =>
        <button key={id} type="button" aria-haspopup="dialog" onClick={() => select(id)}>{documents[id].title}</button>)}
    </nav>
    {selected && <Dialog open title={documents[selected].title} onClose={() => select(null)} size="lg">
      <Policy id={selected} onSelect={select}/>
    </Dialog>}
  </>;
}
