import {useState} from 'react';
import {Ellipsis, Pencil, Trash2, X} from 'lucide-react';
import {BackButton} from '../../components/ui/PageBar';
import {EmptyState, Icon, SearchField} from '../../components/ui/primitives';
import {displayLocale} from '../../lib/preferences';
import type {AskAbout} from './ChatDialogs';
import {MenuButton} from '../../components/ui/MenuButton';
import {chatTitle, type Chat} from './model';

const DAY_MS = 86_400_000;
/** Today shows the time, this week the day, anything older the date. */
function when(at: number, now: number): string {
  const date = new Date(at);
  const style: Intl.DateTimeFormatOptions = date.toDateString() === new Date(now).toDateString() ? {hour: 'numeric', minute: '2-digit'}
    : now - at < 6 * DAY_MS ? {weekday: 'long'} : {day: 'numeric', month: 'short', year: 'numeric'};
  return new Intl.DateTimeFormat(displayLocale(), style).format(date);
}

/** Looks in the name of a chat and in everything that was written in it. */
function matching(chats: readonly Chat[], search: string): readonly Chat[] {
  const words = search.trim().toLocaleLowerCase();
  if (!words) return chats;
  return chats.filter(chat => [chatTitle(chat), ...chat.messages.map(message => message.kind === 'designs' ? message.look : message.text)]
    .some(text => text.toLocaleLowerCase().includes(words)));
}

/** Every chat kept on this device. On a phone it takes the place of the conversation, on a large screen it stays beside it. */
export function ChatList({chats, current, onOpen, onAsk, onBack, onClose}: {
  chats: readonly Chat[]; current: string; onOpen: (chat: Chat) => void; onAsk: (about: AskAbout) => void;
  /** Null beside the conversation, where there is nothing to go back to. */
  onBack: (() => void) | null; onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const found = matching(chats, search);
  const now = Date.now();
  return <section className="chat-list" aria-labelledby="chat-list-title">
    <header className={onBack ? 'chat-list-head' : 'chat-list-head beside'}>
      {onBack && <BackButton label="Back to chat" onClick={onBack}/>}
      <h2 id="chat-list-title">Chat history</h2>
      {onBack && <button type="button" className="icon-button" aria-label="Close chat" onClick={onClose}><Icon as={X} size={21}/></button>}
    </header>
    {chats.length === 0 ? onBack ? <EmptyState small title="No chats yet">Your chats with Aries stay on this device and show up here.</EmptyState>
      : <p className="chat-list-none">No chats yet. They stay on this device and show up here.</p> : <>
      <SearchField label="Search chats" value={search} onChange={setSearch} placeholder="Search chats"/>
      <ul>{found.map(chat => <li key={chat.id} data-current={chat.id === current}>
        <button type="button" className="chat-row" aria-current={chat.id === current || undefined} onClick={() => onOpen(chat)}>
          <strong>{chatTitle(chat)}</strong><small>{chat.mode === 'design' ? 'Design, ' : ''}{when(chat.updatedAt, now)}</small></button>
        <MenuButton label={`More for ${chatTitle(chat)}`} icon={Ellipsis} className="row-actions" items={[
          {label: 'Rename', icon: Pencil, act: () => onAsk({kind: 'rename', chat})},
          {label: 'Delete', icon: Trash2, act: () => onAsk({kind: 'delete', chat}), danger: true},
        ]}/>
      </li>)}</ul>
      {found.length === 0 && <p className="chat-list-none" role="status">No chat has these words.</p>}
      <p className="fine-print">Chats stay on this device until you delete them or sign out.</p>
      <button type="button" className="link-button danger" onClick={() => onAsk({kind: 'delete-all'})}>Delete all chats</button>
    </>}
  </section>;
}
