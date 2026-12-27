import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {FileText, LayoutGrid, Palette, Pencil, ScrollText, Trash2} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {useModalDialog} from '../../components/ui/useModalDialog';
import {useTapBeside} from '../../components/ui/useTapBeside';
import type {DraftCurrency} from '../../lib/draft';
import {useMediaQuery} from '../../lib/media';
import {useProfile} from '../../lib/profile';
import {useBarInset} from '../../lib/useBarInset';
import {useWorkspaceData} from '../../lib/workspace';
import {TermsPicker} from '../terms/TermsPicker';
import type {CardActions, ChatActions} from './AnswerCard';
import {ChatBar} from './ChatBar';
import {ChatDialogs, type AskAbout} from './ChatDialogs';
import {ChatHeader} from './ChatHeader';
import {ChatList} from './ChatList';
import {ChatMessages} from './ChatMessages';
import {ChatWelcome} from './ChatWelcome';
import type {MenuItem} from '../../components/ui/MenuButton';
import {chatTitle, type ChatRequest} from './model';
import {useAries} from './useAries';
import {useChatScroll} from './useChatScroll';
import {useChats} from './useChats';
import {useInvoiceTerms} from './useInvoiceTerms';
import {clientNamed, useOwnClients} from './useOwnClients';
import './chat.css';

export interface ChatSheetProps {
  owner: string; open: boolean; request: ChatRequest | null; onClose: () => void;
  currency: DraftCurrency; knownClients: readonly string[]; canDesign: boolean; backgrounds: boolean;
  /** Signed-in account that may use Aries AI, when the service offers it; otherwise everything stays on the device. */
  liveOwner: string | null; allowHelp: boolean; setAllowHelp: (on: boolean) => void;
  onInvoice: () => void; actions: ChatActions;
}

/** Wide enough for the list of chats beside the conversation. */
const TWO_PANES = '(min-width: 900px)';

/** The conversation with Aries, in one large sheet that always fits the space above the keyboard. */
export function ChatSheet({owner, open, request, onClose, currency, knownClients, canDesign, backgrounds, liveOwner, allowHelp, setAllowHelp, onInvoice, actions}: ChatSheetProps) {
  const {ref, handleClose} = useModalDialog(open, onClose);
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const mount = useCallback((element: HTMLDialogElement | null) => { ref.current = element; setDialog(element); }, [ref]);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  useBarInset('--top-h', [head], dialog);
  useBarInset('--bottom-h', [foot], dialog);

  const wide = useMediaQuery(TWO_PANES);
  /** The person's own choice; until they make one, the list shows wherever there is room for it. */
  const [list, setList] = useState<boolean | null>(null);
  const listed = list ?? wide;
  const [about, setAbout] = useState<AskAbout | null>(null);
  const [choosingTerms, setChoosingTerms] = useState(false);

  const {state} = useProfile();
  const {owner: account} = useWorkspaceData();
  const ownClients = useOwnClients(account), sample = knownClients.length > 0;
  const chats = useChats(owner);
  const {chat} = chats;
  const aries = useAries({owner, chats, currency, knownClients: sample ? knownClients : ownClients.map(client => client.name), canDesign, liveOwner, allowHelp, setAllowHelp,
    profile: state.status === 'ready' ? state.profile : null});
  const [terms, setTerms] = useInvoiceTerms();
  const working = aries.working(chat);
  const design = chat.mode === 'design' && canDesign;
  const log = useChatScroll(chat, working !== null, foot);

  // Each request from the app is carried out once.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!request || handled.current === request.id) return;
    handled.current = request.id;
    setList(null);
    const last = chats.refresh();
    if (request.kind === 'design') chats.start('design');
    // Text from the message bar never continues a design chat, where it would go to the design service.
    else aries.send(last.mode === 'design' ? chats.start('general') : last, request.text);
  });

  const close = () => ref.current?.close();
  /** On a phone the list covers the conversation, so choosing a chat brings the conversation back. */
  const showChat = () => {
    if (wide) return;
    setList(null);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('.chat-log')?.focus());
  };
  const start = (mode: 'general' | 'design') => { chats.start(mode); showChat(); };
  const leave = (act: () => void) => () => { onClose(); act(); };

  const written = chat.messages.length > 0;
  const menu: MenuItem[] = [
    {label: 'New invoice', icon: FileText, act: leave(onInvoice)},
    {label: 'Terms and policies', icon: ScrollText, act: () => setChoosingTerms(true)},
    ...(canDesign ? [{label: 'Design a template', icon: Palette, act: () => start('design')}] : []),
    {label: 'Browse templates', icon: LayoutGrid, act: leave(() => actions.onNavigate('templates'))},
    ...(liveOwner ? [{label: 'AI answers', icon: AriesGlyph, on: allowHelp, act: () => { if (allowHelp) setAllowHelp(false); else setAbout({kind: 'ai'}); }}] : []),
    ...(written ? [{label: 'Rename this chat', icon: Pencil, act: () => setAbout({kind: 'rename', chat})},
      {label: 'Delete this chat', icon: Trash2, act: () => setAbout({kind: 'delete', chat}), danger: true}] : []),
  ];
  const cardActions: CardActions = {
    onDraft: (proposal, currency) => leave(() => actions.onDraft(proposal, currency, sample ? null : clientNamed(ownClients, proposal.client)))(), onNavigate: target => leave(() => actions.onNavigate(target))(),
    onUnlock: leave(actions.onUnlock), onSetup: leave(actions.onSetup),
    onTerms: text => leave(() => setTerms(text))(), onDesign: look => aries.design(chat, look),
  };

  const tapBeside = useTapBeside(close);
  return createPortal(<dialog className="chat-sheet" aria-label="Chat with Aries" ref={mount}
    onClose={event => { if (event.target === event.currentTarget) handleClose(); }} {...tapBeside}>
    <div className="chat-surface" data-beside={wide && listed}>
      {listed && <ChatList chats={chats.saved} current={chat.id} onOpen={one => { chats.select(one); showChat(); }} onAsk={setAbout}
        onBack={wide ? null : showChat} onClose={close}/>}
      <div className="chat-main" hidden={listed && !wide}>
        <div className="chat-log" ref={log} tabIndex={-1}>
          {written ? <div className="chat-messages" role="log" aria-label="Messages">
            <ChatMessages key={chat.id} account={account} chat={chat} chats={chats} aries={aries} backgrounds={backgrounds} actions={cardActions}/>
          </div>
            : <ChatWelcome design={design} ai={liveOwner !== null} onDesign={canDesign ? () => start('design') : null}
              onTerms={() => setChoosingTerms(true)} onAsk={text => aries.send(chat, text)}/>}
        </div>
        <ChatHeader title={chatTitle(chat)} wide={wide} listed={listed} sheet={ref} measure={setHead} menu={menu} onClose={close}
          onNew={() => start(chat.mode)} onHistory={() => setList(!listed)}/>
        <ChatBar chat={chat.id} design={design} working={working !== null} measure={setFoot} onSend={text => aries.send(chat, text)} onStop={() => aries.stop(chat)}/>
      </div>
    </div>
    <ChatDialogs about={about} chats={chats} onAllow={() => setAllowHelp(true)} onClose={() => setAbout(null)}/>
    <TermsPicker open={choosingTerms} onClose={() => setChoosingTerms(false)} value={terms} onUse={cardActions.onTerms} onUnlock={cardActions.onUnlock}/>
  </dialog>, document.body);
}
