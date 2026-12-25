import {useState} from 'react';
import {ChevronDown, Mail, TriangleAlert} from 'lucide-react';
import {EmptyState, Icon, SearchField} from '../../components/ui/primitives';
import {ReadingBody} from '../../components/ui/Reading';
import type {Route} from '../../lib/router';
import {supportEmail} from '../settings/supportEmail';
import {findAnswers, type HelpAnswer} from './helpTopics';
import './help.css';

/** Questions by task, closed until asked. A search opens the only answer when there is just one. */
export function HelpCenter({onOpen}: {onOpen: (route: Route) => void}) {
  const [query, setQuery] = useState('');
  const topics = findAnswers(query);
  const found = topics.reduce((count, topic) => count + topic.answers.length, 0);
  const searching = query.trim() !== '';
  return <div className="help">
    <SearchField label="Search help" value={query} onChange={setQuery} placeholder="Search help"/>
    <p className="visually-hidden" role="status">{searching && found > 0 ? `${found} ${found === 1 ? 'answer' : 'answers'} found` : ''}</p>
    {found === 0 && <EmptyState small live level={2} title={`No answers for “${query.trim()}”`}
      action={<button type="button" className="button secondary" onClick={() => setQuery('')}>Clear search</button>}>
      Try one word, like “PDF” or “reminder”. Or write to us below.</EmptyState>}
    {topics.map(topic => <section key={topic.title} className="settings-group" aria-labelledby={'help-' + topic.title}>
      <h2 id={'help-' + topic.title}>{topic.title}</h2>
      <div className="card help-answers">{topic.answers.map(answer =>
        <Answer key={answer.heading + String(searching && found === 1)} answer={answer} open={searching && found === 1} onOpen={onOpen}/>)}</div>
    </section>)}
    <section className="settings-group" aria-labelledby="help-person">
      <h2 id="help-person">Ask a person</h2>
      <div className="card panel-card">
        <p>Didn’t find it? Write to us and a person answers. Leave out passwords, codes and bank details.</p>
        <div className="button-row">
          <a className="button primary" href={supportEmail('Vayad question')}><Icon as={Mail} size={17}/> Email support</a>
          <button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'report'})}><Icon as={TriangleAlert} size={17}/> Report a problem</button>
        </div>
      </div>
    </section>
  </div>;
}

function Answer({answer, open, onOpen}: {answer: HelpAnswer; open: boolean; onOpen: (route: Route) => void}) {
  return <details className="help-answer" open={open}>
    <summary><h3>{answer.heading}</h3><Icon as={ChevronDown} size={18}/></summary>
    <div className="help-body">
      <ReadingBody body={answer.body}/>
      {answer.heading === 'How do I use a template?' && <div>
        <button type="button" className="button secondary" onClick={() => onOpen({view: 'templates'})}>Browse templates</button></div>}
    </div>
  </details>;
}
