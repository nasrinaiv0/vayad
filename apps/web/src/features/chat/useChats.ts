import {useEffect, useRef, useState} from 'react';
import {readChats, writeChats} from '../../lib/chatStore';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {newChat, newId, parseChats, tidyChats, type Chat, type ChatMode, type Message} from './model';

/** One account's chats: kept on this device, newest first. */
export function useChats(owner: string) {
  const {assertCurrent} = useDeviceRecords();
  const [chats, setChats] = useState<readonly Chat[]>(() => parseChats(readChats(owner)));
  const [current, setCurrent] = useState<Chat>(() => newChat('general', Date.now()));
  // Nothing is written until something changes here, so opening the chat can't undo another tab's.
  const changed = useRef(false);
  const stored = useRef(true);

  useEffect(() => {
    if (!changed.current) return;
    // Signing out or clearing the device's data ends this tab's right to store anything.
    try { assertCurrent(); } catch { return; }
    stored.current = writeChats(owner, tidyChats(chats));
  }, [chats, owner, assertCurrent]);

  const open = chats.find(chat => chat.id === current.id) ?? current;

  function change(chat: Chat, edit: (chat: Chat) => Chat, create = false) {
    changed.current = true;
    setChats(all => {
      const known = all.find(one => one.id === chat.id);
      // An answer that arrives after its chat was deleted must not bring the chat back.
      if (!known && !create) return all;
      return [{...edit(known ?? chat), updatedAt: Date.now()}, ...all.filter(one => one.id !== chat.id)];
    });
  }
  const append = (message: Message, about: Partial<Pick<Chat, 'mode' | 'look'>> = {}) => (one: Chat): Chat => ({...one, ...about, messages: [...one.messages, message]});

  return {
    chat: open,
    saved: tidyChats(chats),
    start(mode: ChatMode): Chat {
      const chat = newChat(mode, Date.now());
      setCurrent(chat);
      return chat;
    },
    select: (chat: Chat) => setCurrent(chat),
    /** The person's message: starts the chat if this is its first. */
    say: (chat: Chat, text: string) => change(chat, append({id: newId(), kind: 'person', text}), true),
    add: (chat: Chat, message: Message, about?: Partial<Pick<Chat, 'mode' | 'look'>>) => change(chat, append(message, about)),
    edit: (chat: Chat, message: Message) =>
      change(chat, one => ({...one, messages: one.messages.map(old => old.id === message.id ? message : old)})),
    /** A name of the person's own. An empty one goes back to the first message. The order of the list stays. */
    rename(chat: Chat, name: string) {
      changed.current = true;
      setChats(all => all.map(one => {
        if (one.id !== chat.id) return one;
        const {name: _old, ...rest} = one;
        return name ? {...rest, name} : rest;
      }));
    },
    remove(ids: readonly string[]) {
      changed.current = true;
      setChats(all => all.filter(one => !ids.includes(one.id)));
      if (ids.includes(open.id)) setCurrent(newChat('general', Date.now()));
    },
    /** Another tab, or Clear data, may have changed the list while the sheet was closed. Returns the chat to go on with. */
    refresh(): Chat {
      if (!stored.current) return open; // This device refuses storage: the list lives in this tab only.
      changed.current = false;
      const latest = parseChats(readChats(owner));
      setChats(latest);
      if (!open.messages.length || latest.some(one => one.id === open.id)) return open;
      const fresh = newChat('general', Date.now());
      setCurrent(fresh);
      return fresh;
    },
  };
}
export type Chats = ReturnType<typeof useChats>;
