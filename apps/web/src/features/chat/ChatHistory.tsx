import {useState} from 'react';
import {EmptyState} from '../../components/ui/primitives';
import {displayLocale} from '../../lib/preferences';
import {chatTitle, type Chat} from './model';

const DAY_MS = 86_400_000;
/** Today shows the time, this week the day, anything older the date. */
function when(at: number, now: number): string {
  const date = new Date(at);
  const style: Intl.DateTimeFormatOptions = date.toDateString() === new Date(now).toDateString() ? {hour: 'numeric', minute: '2-digit'}
    : now - at < 6 * DAY_MS ? {weekday: 'long'} : {day: 'numeric', month: 'short', year: 'numeric'};
  return new Intl.DateTimeFormat(displayLocale(), style).format(date);
}

export function ChatHistory({chats, current, onOpen, onClear}: {
  chats: readonly Chat[]; current: string; onOpen: (chat: Chat) => void; onClear: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!chats.length) return <EmptyState title="No chats yet" level={2}>Your chats with Aries stay on this device and show up here.</EmptyState>;
  const now = Date.now();
  return <section className="chat-history" aria-labelledby="chat-history-title">
    <h2 id="chat-history-title">Chat history</h2>
    <ul>{chats.map(chat => <li key={chat.id}>
      <button type="button" aria-current={chat.id === current || undefined} onClick={() => onOpen(chat)}>
        <strong>{chatTitle(chat)}</strong><small>{chat.mode === 'design' ? 'Design' : 'Chat'}, {when(chat.updatedAt, now)}</small></button>
    </li>)}</ul>
    <p className="fine-print">Chats stay on this device.</p>
    {asking ? <div className="button-row" role="group" aria-label="Delete all chats?">
      <button type="button" className="button secondary" autoFocus onClick={() => setAsking(false)}>Keep chats</button>
      <button type="button" className="button danger" onClick={onClear}>Delete all</button>
    </div> : <button type="button" className="link-button danger" onClick={() => setAsking(true)}>Delete all chats</button>}
  </section>;
}
