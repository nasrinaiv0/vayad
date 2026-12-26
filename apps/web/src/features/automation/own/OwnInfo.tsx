import {Dialog} from '../../../components/ui/Dialog';

export type InfoPage = 'check' | 'paid' | 'review';
const PAGES: Readonly<Record<InfoPage, {title: string; text: string}>> = {
  check: {title: 'Check payment & replies', text: 'Before a message is ready, Vayad checks that something is still left to pay. You see replies in your own apps, so look there before you send.'},
  paid: {title: 'Paid in full', text: 'Reminders stop by themselves when the invoice is paid or archived. After a part payment, the next message asks only for the rest.'},
  review: {title: 'Needs review', text: 'When a client answers or needs more time, pause their reminders. Continue when you’re ready, or skip one message.'},
};

/** What the lower half of the map stands for in a person's own plan. */
export function OwnInfo({page, close, test}: {page: InfoPage; close: () => void; test: (path: 'paid' | 'review') => void}) {
  const {title, text} = PAGES[page];
  return <Dialog open size="sm" title={title} onClose={close} footer={<div className="button-row stretch">
    <button type="button" className={page === 'check' ? 'button primary' : 'button secondary'} onClick={close}>Close</button>
    {page !== 'check' && <button type="button" className="button primary" onClick={() => test(page)}>Test this path</button>}
  </div>}><p>{text}</p></Dialog>;
}
