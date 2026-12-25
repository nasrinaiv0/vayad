import {BackButton, PageBar} from '../../components/ui/PageBar';
import {useState} from 'react';
import {backLabel, goBack} from '../../lib/router';
import '../settings/settings.css';
import '../settings/policies.css';
import {SearchField} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {documents, ReadingTitle, ReadingBody} from '../../components/ui/Reading';

const normalize = (text: string) => text.trim().toLowerCase().replace(/[-\s]+/g, ' ');

export function Help({onOpen}: {onOpen: (route: Route) => void}) {
  const [query, setQuery] = useState('');
  const term = normalize(query);
  const answers = documents.support.sections.filter(({heading, body}) =>
    normalize(heading + ' ' + body).includes(term));
  return <section className="settings help" aria-labelledby="help-title">
    <PageBar>
      <BackButton label={backLabel({view: 'settings', section: null})} onClick={() => goBack({view: 'settings', section: 'help-about'})}/>
      <h1 id="help-title">Help Center</h1>
    </PageBar>
    <div className="settings-scroll" tabIndex={0}>
      <div className="reader">
        <ReadingTitle title="Help Center" help/>
        <SearchField label="Search help articles" value={query} onChange={setQuery} placeholder="Search help articles"/>
        <p className="visually-hidden" role="status">{answers.length} articles</p>
        {answers.length === 0 && <div className="reader-card">
          <p>No answers found. Try “draft”, “sign in” or “reminder”.</p>
        </div>}
        {answers.map(section => <section className="reader-card" key={section.heading}>
          <h2>{section.heading}</h2>
          <ReadingBody body={section.body}/>
          {section === documents.support.sections[0] &&
            <button type="button" className="reader-action" onClick={() => onOpen({view: 'templates'})}>Browse templates</button>}
        </section>)}
        <div className="reader-end">
          <a href="mailto:support@nasrinai.com">Contact support</a>
          <button type="button" onClick={() => onOpen({view: 'settings', section: 'report'})}>Report a problem</button>
        </div>
      </div>
    </div>
  </section>;
}
