import {useState} from 'react';
import {isAbort} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {usePlanRequest} from '../../lib/planRequest';
import type {BusinessProfile} from '../../lib/profile';
import {isDesignSet, type TemplateSpec} from '../design/spec';
import {useAiConsent} from './consent';
import {answerHere, type DeviceAnswer} from './deviceAnswers';
import {describeProblem, designBrief, messageOf} from './designRequests';
import {askAries, failureOf} from './liveAssistant';
import {newId, refineLook, type Chat, type Message, type Retry} from './model';
import {hasPrivateDetails, PRIVATE_DETAILS} from './privateDetails';
import {parseRequest} from './proposal';
import type {Chats} from './useChats';
import {usePictures} from './usePictures';
import {useRuns, type Working} from './useRuns';

const ASK_LOOK = 'What should your invoice look like? Tell me the colors, mood or pattern.';
const problem = (text: string, retry: Retry = null): Message => ({id: newId(), kind: 'problem', text, retry});
const onDevice = ({text, card}: Omit<DeviceAnswer, 'clear'>, note?: string): Message =>
  ({id: newId(), kind: 'text', text, source: 'device', ...(card ? {card} : {}), ...(note ? {note} : {})});

/** The last thing the person wrote, and the chat up to it. */
function lastAsked(messages: readonly Message[]): {text: string; until: readonly Message[]} | null {
  const at = messages.map(message => message.kind).lastIndexOf('person');
  const asked = messages[at];
  return asked?.kind === 'person' ? {text: asked.text, until: messages.slice(0, at + 1)} : null;
}

/**
 * Answers a message. A simple invoice, a page or ready-made wording is worked out on this device. Text leaves it in
 * two cases only, each after the person allowed it: a message to Aries AI, and the look of a design.
 */
export function useAries({owner, chats, currency, knownClients, canDesign, liveOwner, allowHelp, setAllowHelp, profile}: {
  /** Whose device records these are. */
  owner: string; chats: Chats; currency: DraftCurrency; knownClients: readonly string[]; canDesign: boolean;
  liveOwner: string | null; allowHelp: boolean; setAllowHelp: (allowed: boolean) => void; profile: BusinessProfile | null;
}) {
  const request = usePlanRequest();
  const runs = useRuns();
  const pictures = usePictures(profile, runs);
  /** The person said "Not now" to the question about AI. It isn't asked again unless they ask for it. */
  const [later, setLater] = useState(false);
  const [reopened, setReopened] = useState<string | null>(null);
  const [designsAllowed, setDesignsAllowed] = useAiConsent(owner, 'designs');
  /** A design or background that waits for the person's yes, and the chat it belongs to. */
  const [wish, setWish] = useState<{chat: string; go: () => void} | null>(null);
  const {working, run} = runs;

  const whenDesignsAllowed = (chat: Chat, go: () => void) => { if (designsAllowed) go(); else setWish({chat: chat.id, go}); };

  const design = (chat: Chat, look: string) => whenDesignsAllowed(chat, () => makeDesigns(chat, look));
  function makeDesigns(chat: Chat, look: string) {
    void run(chat.id, 'designing', async signal => {
      try {
        const set = await request('/api/v1/designs/generate', isDesignSet, signal, designBrief(look, profile));
        if (!signal.aborted) chats.add(chat, {id: newId(), kind: 'designs', look, set, index: 0}, {mode: 'design', look});
      } catch (error) {
        // A declined description is forgotten, so the next message starts from the last look that worked.
        if (!signal.aborted && !isAbort(error)) chats.add(chat, problem(messageOf(error, 'Designs are unavailable. Try again.'), {look}), {mode: 'design'});
      }
    });
  }

  /** Sends the end of this chat to Aries AI. If that fails, what this device can answer takes over. */
  function ask(chat: Chat, messages: readonly Message[], text: string) {
    if (!liveOwner) return;
    void run(chat.id, 'thinking', async signal => {
      try {
        const {text: answer, card, nothingDone} = await askAries(liveOwner, messages, {currency, canDesign}, signal);
        if (!signal.aborted) chats.add(chat, {id: newId(), kind: 'text', text: answer, source: 'model', ...(card ? {card} : {}), ...(nothingDone ? {nothingDone} : {})});
      } catch (error) {
        if (signal.aborted || isAbort(error)) return;
        const here = answerHere(text, {currency, knownClients}), reason = failureOf(error);
        chats.add(chat, here.card ? onDevice(here, reason + ' This comes from your device.') : problem(reason, 'ask'));
      }
    });
  }

  function describe(chat: Chat, look: string) {
    const wrong = describeProblem(look);
    if (wrong) chats.add(chat, problem(wrong));
    else if (look.length < 3) chats.add(chat, onDevice({text: ASK_LOOK}), {mode: 'design'});
    else if (chat.mode === 'design') design(chat, look);
    else chats.add(chat, onDevice({text: 'I can design that.', card: {kind: 'design', look}}));
  }

  /** `messages` ends with the text to answer. `allowed` is passed when the person just said yes. */
  function respond(chat: Chat, messages: readonly Message[], text: string, allowed = allowHelp) {
    const parsed = parseRequest(text, knownClients, currency);
    // A price or one of the person's own clients means a real invoice, which is drafted here even in a design chat.
    const invoice = parsed.kind === 'draft' && (Number(parsed.unitPrice) > 0 || knownClients.includes(parsed.client));
    if (chat.mode === 'design' && canDesign && !invoice) {
      const fresh = parsed.kind === 'design' && parsed.description.length > 2;
      describe(chat, refineLook(fresh ? '' : chat.look, fresh ? parsed.description : text));
      return;
    }
    if (parsed.kind === 'design') {
      if (canDesign) describe(chat, parsed.description);
      else chats.add(chat, onDevice({text: 'I can take you there.', card: {kind: 'page', page: 'templates'}}));
      return;
    }
    const here = answerHere(text, {currency, knownClients});
    if (here.clear || !liveOwner) chats.add(chat, onDevice(here));
    else if (!allowed) { if (later) chats.add(chat, onDevice(here)); } // Without an answer the question about AI shows.
    else if (hasPrivateDetails(text)) chats.add(chat, problem(PRIVATE_DETAILS));
    else ask(chat, messages, text);
  }

  function send(chat: Chat, text: string) {
    if (working[chat.id]) return;
    // Something new was said, so an open question about a design is over. A new look asks again.
    if (wish?.chat === chat.id) setWish(null);
    chats.say(chat, text);
    respond(chat, [...chat.messages, {id: newId(), kind: 'person', text}], text);
  }
  function askAgain(chat: Chat, allowed = allowHelp) {
    const last = lastAsked(chat.messages);
    if (last && !working[chat.id]) respond(chat, last.until, last.text, allowed);
  }

  /** The person's last message has no answer yet: AI needs their choice, or the app closed while it was working. */
  const waiting = (chat: Chat) => !working[chat.id] && wish?.chat !== chat.id && chat.messages.at(-1)?.kind === 'person';
  const mayAsk = (chat: Chat) => !!liveOwner && !allowHelp && !(chat.mode === 'design' && canDesign);
  return {
    pictures, send, design, askAgain,
    /** One background for one of the designs. */
    paint: (chat: Chat, {id, look}: {id: string; look: string}, index: number, spec: TemplateSpec) =>
      whenDesignsAllowed(chat, () => { void pictures.paint(id, index, spec, look); }),
    working: (chat: Chat): Working | null => working[chat.id] ?? null,
    stop(chat: Chat) {
      const kind = working[chat.id];
      runs.stop(chat.id);
      if (kind) chats.add(chat, kind === 'thinking' ? problem('Stopped.', 'ask') : problem('Stopped. Nothing was changed.'));
    },
    consent: {
      asking: (chat: Chat) => mayAsk(chat) && (waiting(chat) || reopened === chat.id),
      /** Someone who said not now can still change their mind under an answer from this device. */
      offered: (chat: Chat) => mayAsk(chat) && later,
      open: (chat: Chat) => setReopened(chat.id),
      allow(chat: Chat) {
        setReopened(null);
        setAllowHelp(true);
        askAgain(chat, true);
      },
      later(chat: Chat) {
        setLater(true);
        setReopened(null);
        const last = waiting(chat) ? lastAsked(chat.messages) : null;
        if (last) chats.add(chat, onDevice(answerHere(last.text, {currency, knownClients})));
      },
    },
    designConsent: {
      asking: (chat: Chat) => !working[chat.id] && wish?.chat === chat.id,
      allow() {
        setDesignsAllowed(true);
        setWish(null);
        wish?.go();
      },
      later(chat: Chat) {
        setWish(null);
        chats.add(chat, onDevice({text: 'Nothing was sent. You can look at the ready-made designs instead.', card: {kind: 'page', page: 'templates'}}));
      },
    },
    /** The app closed while this message was being answered. */
    unanswered: (chat: Chat) => !mayAsk(chat) && waiting(chat),
  };
}
export type Aries = ReturnType<typeof useAries>;
