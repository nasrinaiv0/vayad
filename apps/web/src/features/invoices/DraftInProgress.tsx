import {DispatchMark} from '../../components/ui/DispatchMark';
import {useDraft} from '../../lib/draft';

export function DraftInProgress({onOpen}: {onOpen: () => void}) {
  const {draft, dirty} = useDraft();
  if (!dirty) return null;
  return <button type="button" className="card resume" onClick={onOpen}>
    <span className="row-icon accent"><DispatchMark mode="folder"/></span>
    <span className="row-main"><strong>Continue your draft</strong><small><bdi>{draft.clientName || 'No client yet'}</bdi> · {draft.lines.length} {draft.lines.length === 1 ? 'item' : 'items'} · {draft.currency}</small></span>
    <span className="chevron" aria-hidden="true"/>
  </button>;
}
