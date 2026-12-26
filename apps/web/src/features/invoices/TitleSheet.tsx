import {Dialog} from '../../components/ui/Dialog';
import {TitleChoice} from './TitleChoice';

/** The title of this invoice. The next new one starts with it too. */
export function TitleSheet({title, onTitle, onClose}: {title: string; onTitle: (title: string) => void; onClose: () => void}) {
  return <Dialog open live onClose={onClose} title="Title" size="sm" description="New invoices start with this title."
    footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <TitleChoice value={title} onChange={onTitle}/>
  </Dialog>;
}
