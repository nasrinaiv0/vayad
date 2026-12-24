import {BackHeader} from '../settings/BackHeader';
import {useState} from 'react';
import {ChevronLeft} from 'lucide-react';
import {goBack, previousView} from '../../lib/router';
import '../settings/settings.css';
import '../settings/policies.css';
import {Icon, SearchField} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {documents, ReadingTitle, ReadingBody} from '../../components/ui/Reading';

const normalize = (text: string) => text.trim().toLowerCase().replace(/[-\s]+/g, ' ');

export function Help({onOpen}: {onOpen: (route: Route) => void}) {
  const [query, setQuery] = useState('');
  const term = normalize(query);
  const answers = documents.support.sections.filter(({heading, body}) =>
    normalize(heading + ' ' + body).includes(term));
  const source = previousView();
  return <section className="settings help" aria-labelledby="help-title">
    <BackHeader>
      <button type="button" className="icon-button settings-back" aria-label={source ? 'Back to ' + source : 'Back to settings'}
        onClick={() => goBack({view:'settings',section:'help-about'})}><Icon as={ChevronLeft} size={23}/></button>
      <h1 id="help-title">Help Center</h1>
    </BackHeader>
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
