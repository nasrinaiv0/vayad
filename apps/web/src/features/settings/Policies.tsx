import {useRef} from 'react';
import {documents, ReadingTitle, ReadingBody} from '../../components/ui/Reading';
import './policies.css';
import {Glide} from '../../components/ui/Glide';
import {POLICIES, type PolicyId} from './policyNames';

/** Use the same bundled copy as the public pages. Opening a policy never needs a session or an API. */
export function Policy({id, onSelect}: {id: PolicyId; onSelect: (next: PolicyId) => void}) {
  const indexTitle = useRef<HTMLElement>(null);
  const doc = documents[id];
  return <article className="reader policy-reader" aria-label={doc.title}>
    <ReadingTitle title={doc.title} version={doc.version}/>
    <nav className="reader-tabs" aria-label="Policy documents">
      {POLICIES.map(({id: next, tab}) => <button key={next} type="button" aria-current={id===next?'page':undefined}
        onClick={event => {
          if (next === id) return;
          event.currentTarget.closest('.settings-scroll, .sheet-content')?.scrollTo(0, 0);
          onSelect(next);
        }}>{tab}</button>)}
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
