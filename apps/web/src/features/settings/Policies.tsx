import {useEffect, useRef, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import './policies.css';
import {Badge, ErrorState} from '../../components/ui/primitives';
import {getJson, isArrayOf, isObject} from '../../lib/api';
import type {components} from '../../schema';
import {PanelSkeleton} from '../../components/ui/Skeletons';

export type PolicyId = 'terms-of-service' | 'privacy-policy' | 'retention';
type PolicyDraft = components['schemas']['PolicyDraft'];
type Market = components['schemas']['MarketReview'];

function isPolicy(value: unknown): value is PolicyDraft {
  return isObject(value) && typeof value.title === 'string' && typeof value.version === 'string' &&
    value.status === 'review-draft' && Array.isArray(value.sections) &&
    value.sections.every(section => isObject(section) && typeof section.heading === 'string' && typeof section.body === 'string');
}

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

export function Policy({id}: {id: PolicyId}) {
  const indexTitle = useRef<HTMLElement>(null);
  const {state, retry} = useContent('/api/v1/settings/policies/' + id, isPolicy);
  if (state.failed) return <ErrorState message="This policy draft could not be loaded." onRetry={retry}/>;
  if (!state.data) return <PanelSkeleton label="Loading policy draft" rows={5}/>;
  return <article className="card panel-card policy-reader" aria-label={state.data.title}>
    <div className="policy-version">
      <Badge>Draft for review</Badge>
      <p className="fine-print">Version {state.data.version}. Pending approval.</p>
    </div>
    <details className="policy-index"><summary ref={indexTitle}>On this page</summary>
      {state.data.sections.map((section, index) => <button type="button" key={index} onClick={() => {
        const heading = document.getElementById(id + '-section-' + index);
        heading?.focus({preventScroll: true});
        heading?.scrollIntoView({block: 'start'});
      }}>{section.heading}</button>)}
    </details>
    {state.data.sections.map((section,index) => <section key={section.heading} className="panel-card"><h2 id={id + '-section-' + index} tabIndex={-1}>{section.heading}</h2><p>{section.body}</p></section>)}
    <button className="link-button" type="button" onClick={() => {
      indexTitle.current?.focus({preventScroll: true});
      indexTitle.current?.scrollIntoView({block: 'start'});
    }}>Back to contents</button>
  </article>;
}

const documents: Record<PolicyId, string> = {
  'terms-of-service': 'Terms of Service', 'privacy-policy': 'Privacy Policy', retention: 'Data retention policy',
};

/** Open the same versioned document without leaving the sign-in or code step. */
export function PolicyLinks({compact = false}: {compact?: boolean}) {
  const [selected, select] = useState<PolicyId | null>(null);
  return <>
    <nav className="policy-links" aria-label="Legal">
      {(Object.keys(documents) as PolicyId[]).filter(id => !compact || id !== 'retention').map(id =>
        <button key={id} type="button" aria-haspopup="dialog" onClick={() => select(id)}>{documents[id]}</button>)}
    </nav>
    {selected && <Dialog open title={documents[selected]} onClose={() => select(null)} size="lg">
      <Policy key={selected} id={selected}/>
    </Dialog>}
  </>;
}
