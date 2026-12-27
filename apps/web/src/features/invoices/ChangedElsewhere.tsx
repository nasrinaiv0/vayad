import {Dialog} from '../../components/ui/Dialog';
import {useDraft} from '../../lib/draft';

/** This tab and another one both changed the open invoice, and the device keeps one. The person says which. */
export function ChangedElsewhere() {
  const {changedElsewhere, pickCopy} = useDraft();
  if (!changedElsewhere) return null;
  return <Dialog open size="sm" title="Changed in another tab" onClose={() => pickCopy('later')}
    description="Your invoice was changed here and in another tab. Which one do you want to keep?"
    footer={<div className="button-row stretch"><button type="button" className="button secondary" onClick={() => pickCopy('other')}>Use the other one</button>
      <button type="button" className="button primary" data-autofocus onClick={() => pickCopy('this')}>Keep this one</button></div>}><></></Dialog>;
}
