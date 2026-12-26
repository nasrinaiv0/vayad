import {useState, type FormEvent} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {AI_QUESTIONS, Consent} from './AriesParts';
import {chatTitle, MAX_TITLE, type Chat} from './model';
import type {Chats} from './useChats';

export type AskAbout = {kind: 'rename' | 'delete'; chat: Chat} | {kind: 'delete-all'} | {kind: 'ai'};

/** The questions a chat can raise: its new name, whether to delete it, and whether Aries may use AI. */
export function ChatDialogs({about, chats, onAllow, onClose}: {about: AskAbout | null; chats: Chats; onAllow: () => void; onClose: () => void}) {
  if (!about) return null;
  if (about.kind === 'rename') return <RenameChat chat={about.chat} onSave={name => { chats.rename(about.chat, name); onClose(); }} onClose={onClose}/>;
  if (about.kind === 'ai') return <Dialog open onClose={onClose} title={AI_QUESTIONS.answers.title}><Consent onAllow={() => { onAllow(); onClose(); }} onLater={onClose}/></Dialog>;
  const all = about.kind === 'delete-all';
  const remove = () => { chats.remove(all ? chats.saved.map(chat => chat.id) : [about.chat.id]); onClose(); };
  return <Dialog open onClose={onClose} size="sm" title={all ? 'Delete all chats?' : 'Delete this chat?'}
    description={all ? 'Every chat on this device is removed. You can’t undo this.' : `“${chatTitle(about.chat)}” is removed from this device. You can’t undo this.`}>
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus onClick={onClose}>{all ? 'Keep chats' : 'Keep chat'}</button>
      <button type="button" className="button danger" onClick={remove}>{all ? 'Delete all' : 'Delete chat'}</button>
    </div>
  </Dialog>;
}

function RenameChat({chat, onSave, onClose}: {chat: Chat; onSave: (name: string) => void; onClose: () => void}) {
  const [name, setName] = useState(chatTitle(chat));
  const save = (event: FormEvent) => { event.preventDefault(); onSave(name.trim()); };
  return <Dialog open onClose={onClose} size="sm" title="Rename chat">
    <form className="form-stack" onSubmit={save}>
      <label className="field"><span className="field-label">Name</span>
        <input value={name} maxLength={MAX_TITLE} data-autofocus autoComplete="off" onFocus={event => event.target.select()} onChange={event => setName(event.target.value)}/></label>
      <button type="submit" className="button primary block">Save name</button>
    </form>
  </Dialog>;
}
