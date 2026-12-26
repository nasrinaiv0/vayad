import {useEffect, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {ErrorState} from '../../components/ui/primitives';
import {formatDate} from '../../lib/format';
import {readAiReports, REPORT_FEATURES, REPORT_REASONS, type AiReport} from './reportedAnswers';

type State = {status: 'loading'} | {status: 'error'} | {status: 'ready'; reports: AiReport[]};

/** The AI answers people reported, newest first. The database deletes each one after 180 days. */
export function ConsoleReports({owner}: {owner: string}) {
  const [state, setState] = useState<State>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<AiReport | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readAiReports(owner, controller.signal).then(reports => setState({status: 'ready', reports}),
      () => { if (!controller.signal.aborted) setState({status: 'error'}); });
    return () => controller.abort();
  }, [owner, attempt]);

  if (state.status === 'error') return <ErrorState message="The reported answers could not be loaded." onRetry={() => { setState({status: 'loading'}); setAttempt(n => n + 1); }}/>;
  return <section className="panel-stack" aria-labelledby="reported-answers" aria-busy={state.status === 'loading'}>
    <h2 id="reported-answers" className="choice-title">Reported answers</h2>
    {state.status === 'ready' && (state.reports.length === 0
      ? <p className="fine-print">Nobody has reported an answer in the last 180 days.</p>
      : <ul className="card grouped">{state.reports.map(report => <li key={report.id} className="grouped-row-wrap">
        <button type="button" className="grouped-row" onClick={() => setChosen(report)}><span className="grouped-label">{REPORT_REASONS[report.reason]}
          <small>{REPORT_FEATURES[report.feature]}, {formatDate(report.at)}</small></span></button></li>)}</ul>)}
    <Dialog open={chosen !== null} onClose={() => setChosen(null)} title={chosen ? REPORT_REASONS[chosen.reason] : ''}
      description={chosen ? `${REPORT_FEATURES[chosen.feature]}, reported ${formatDate(chosen.at)}` : ''}>
      {chosen && <dl className="console-report">
        <div><dt>What AI wrote</dt><dd>{chosen.answer}</dd></div>
        {chosen.note && <div><dt>What they added</dt><dd>{chosen.note}</dd></div>}
      </dl>}
    </Dialog>
  </section>;
}
