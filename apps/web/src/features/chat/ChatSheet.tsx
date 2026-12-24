import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {EdgeBlur} from '../../components/ui/EdgeBlur';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {PLAIN_GLASS, useGlass} from '../../components/ui/glass';
import {useMessageField} from '../../components/ui/useMessageField';
import {useModalDialog} from '../../components/ui/useModalDialog';
import type {DraftCurrency} from '../../lib/draft';
import {useProfile} from '../../lib/profile';
import {useBarInset} from '../../lib/useBarInset';
import {ChatHeader} from './ChatHeader';
import {ChatHistory} from './ChatHistory';
import {ChatMessages, ChatWelcome, DesignNotice, type ChatActions} from './ChatMessages';
import {chatTitle, MAX_LOOK, type ChatRequest} from './model';
import {useAries} from './useAries';
import {useChatScroll} from './useChatScroll';
import {useChats} from './useChats';
import './chat.css';

export interface ChatSheetProps {
  owner: string; open: boolean; request: ChatRequest | null; onClose: () => void;
  currency: DraftCurrency; knownClients: readonly string[]; canDesign: boolean; backgrounds: boolean;
  /** Signed-in account that may use Aries AI, when the service offers it; otherwise everything stays on the device. */
  liveOwner: string | null; allowHelp: boolean; setAllowHelp: (on: boolean) => void;
  onInvoice: () => void; actions: ChatActions;
}

/** The conversation with Aries, in one large sheet that always fits the space above the keyboard. */
export function ChatSheet({owner, open, request, onClose, currency, knownClients, canDesign, backgrounds, liveOwner, allowHelp, setAllowHelp, onInvoice, actions}: ChatSheetProps) {
  const {ref, handleClose} = useModalDialog(open, onClose);
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const mount = useCallback((element: HTMLDialogElement | null) => { ref.current = element; setDialog(element); }, [ref]);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  useBarInset('--top-h', [head], dialog);
  useBarInset('--bottom-h', [foot], dialog);
  const [history, setHistory] = useState(false);
  const {state} = useProfile();
  const chats = useChats(owner);
  const {chat} = chats;
  const aries = useAries({chats, currency, knownClients, canDesign, liveOwner, allowHelp, profile: state.status === 'ready' ? state.profile : null});
  const working = aries.working(chat);
  const design = chat.mode === 'design' && canDesign;
  const {empty, submit, field, ref: input} = useMessageField(text => aries.send(chat, text), {blocked: working !== null, ...(design ? {limit: MAX_LOOK} : {})});
  const bar = useGlass(PLAIN_GLASS);
  const log = useChatScroll(chat, working !== null, foot);

  // Each request from the app is carried out once.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!request || handled.current === request.id) return;
    handled.current = request.id;
    setHistory(false);
    const last = chats.refresh();
    if (request.kind === 'design') chats.start('design');
    // Text from the message bar never continues a design chat, where it would go to the design service.
    else aries.send(last.mode === 'design' ? chats.start('general') : last, request.text);
  });

  const close = () => ref.current?.close();
  const start = (mode: 'general' | 'design') => {
    chats.start(mode);
    setHistory(false);
    if (matchMedia('(pointer: fine)').matches) input.current?.focus();
  };
  const leave = (act: () => void) => () => { onClose(); act(); };

  return createPortal(<dialog className="chat-sheet" aria-label="Chat with Aries" ref={mount}
    onClose={event => { if (event.target === event.currentTarget) handleClose(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="chat-surface">
      <div className="chat-log" ref={log} tabIndex={-1}>
        {history ? <ChatHistory chats={chats.saved} current={chat.id} onOpen={one => { chats.select(one); setHistory(false); }} onClear={() => chats.remove(chats.saved.map(one => one.id))}/>
          : chat.messages.length ? <div className="chat-messages" role="log" aria-label="Messages">
            <ChatMessages key={chat.id} chat={chat} chats={chats} aries={aries} backgrounds={backgrounds}
              help={liveOwner && !allowHelp ? {allow: () => setAllowHelp(true)} : null}
              actions={{onDraft: proposal => leave(() => actions.onDraft(proposal))(), onNavigate: target => leave(() => actions.onNavigate(target))(), onUnlock: leave(actions.onUnlock), onSetup: leave(actions.onSetup)}}/>
          </div>
          : <ChatWelcome chat={chat} onDesign={canDesign ? () => start('design') : null} onAsk={text => aries.send(chat, text)}/>}
      </div>
      <ChatHeader title={history ? 'History' : chatTitle(chat)} history={history} sheet={ref} measure={setHead} onClose={close}
        onNew={() => start(chat.mode)} onHistory={() => setHistory(on => !on)}
        menu={{
          onDesign: canDesign ? () => start('design') : null, onInvoice: leave(onInvoice), onTemplates: leave(() => actions.onNavigate('templates')),
          help: liveOwner ? {on: allowHelp, set: setAllowHelp} : null,
          onDelete: chat.messages.length ? () => { chats.remove([chat.id]); setHistory(false); } : null,
        }}/>
      <div className="chat-foot" ref={setFoot} hidden={history}>
        <EdgeBlur/>
        <form ref={bar} className="chat-bar" onSubmit={submit} aria-label="Message Aries">
          <textarea {...field} className="chat-field" data-autofocus={typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches ? '' : undefined}
            aria-label="Message" placeholder={design ? 'Colors, mood or what to change…' : 'Ask Aries…'}/>
          <button type="submit" className="composer-round composer-send" aria-label="Send" disabled={empty || working !== null}><DispatchMark mode="plane"/></button>
        </form>
        {design && <DesignNotice/>}
      </div>
    </div>
  </dialog>, document.body);
}
