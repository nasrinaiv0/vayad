import {useState, type FormEvent} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {MAX_NOTE, reportProblem, sendReport, type AiAnswer} from './aiReport';
import './aries.css';

const REASONS = [{value: 'offensive', label: 'Rude or hateful'}, {value: 'unsafe', label: 'Harmful or unsafe'},
  {value: 'wrong', label: 'Wrong or misleading'}, {value: 'other', label: 'Something else'}] as const;
const WHAT: Record<AiAnswer['feature'], {title: string; sent: string}> = {
  chat: {title: 'Report this answer', sent: 'We send this answer with your report.'},
  terms: {title: 'Report this wording', sent: 'We send this wording with your report.'},
  design: {title: 'Report this design', sent: 'We send the design’s name, its colors and your description with your report.'},
  background: {title: 'Report this background', sent: 'We send the design’s name, its colors and your description, but not the picture. Tell us what it shows.'},
};

/** The button that was pressed is gone, so the focus moves to the one that takes its place. */
const takeFocus = (button: HTMLButtonElement | null) => button?.focus();

type State = {step: 'ask'; problem?: string} | {step: 'send'} | {step: 'done'};

/** What is wrong with something AI made. It reaches the owner of Vayad with the answer itself. */
export function ReportAnswer({owner, answer, onClose}: {owner: string; answer: AiAnswer; onClose: () => void}) {
  const [reason, setReason] = useState<(typeof REASONS)[number]['value'] | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<State>({step: 'ask'});
  const {title, sent} = WHAT[answer.feature];
  const sending = state.step === 'send';

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!reason || sending) return;
    setState({step: 'send'});
    try {
      await sendReport(owner, answer, reason, note.trim());
      setState({step: 'done'});
    } catch (error) { setState({step: 'ask', problem: reportProblem(error)}); }
  }

  if (state.step === 'done') return <Dialog open onClose={onClose} size="sm" title="Report sent">
    <div className="form-stack">
      <p role="status">Thank you. We read every report.</p>
      <button type="button" className="button primary block" ref={takeFocus} onClick={onClose}>Done</button>
    </div>
  </Dialog>;
  return <Dialog open onClose={onClose} busy={sending} size="sm" title={title}>
    <form className="form-stack" onSubmit={event => void send(event)}>
      <fieldset className="report-reasons" disabled={sending}>
        <legend>What is wrong with it?</legend>
        {REASONS.map(({value, label}) => <label key={value}>
          <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)}/>{label}</label>)}
      </fieldset>
      <label className="field"><span className="field-label">Anything to add? (optional)</span>
        <textarea rows={2} value={note} maxLength={MAX_NOTE} disabled={sending} onChange={event => setNote(event.target.value)}/></label>
      <p className="answer-note">{sent} We delete both after 180 days.</p>
      {state.step === 'ask' && state.problem && <p className="field-error" role="alert">{state.problem}</p>}
      <button type="submit" className="button primary block" disabled={!reason || sending}>{sending ? 'Sending…' : 'Send report'}</button>
    </form>
  </Dialog>;
}
