import {useCallback, useEffect, useRef, useState} from 'react';
import {isAbort} from '../../lib/api';
import type {DraftCurrency} from '../../lib/draft';
import {usePlanRequest} from '../../lib/planRequest';
import type {BusinessProfile} from '../../lib/profile';
import {isDesignSet, type TemplateSpec} from '../design/spec';
import {describeProblem, designBrief, isBackgroundReply, NO_BACKGROUND, type Background} from './designRequests';
import {askAries, failureOf, helpTopic, type LiveFailure} from './liveAssistant';
import {newId, refineLook, type Chat, type Message} from './model';
import {NAVIGATE_LABEL, parseRequest, type NavigateTarget} from './proposal';
import type {Chats} from './useChats';

const FALLBACK_NOTE: Record<LiveFailure, string> = {
  session: 'Sign in again to use Aries AI. Here is the on-device suggestion.',
  limit: 'The AI service has reached its limit. Here is the on-device suggestion.',
  unavailable: 'Aries AI is unavailable right now. Here is the on-device suggestion.',
};
const ASK_LOOK = 'What should your invoice look like? Tell me the colors, mood or pattern.';
const unknown = (canDesign: boolean) => `I can’t answer that offline yet. Ask me to ${canDesign ? 'design a template, ' : ''}draft an invoice or find a client.`;
const messageOf = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;
const device = (text: string): Message => ({id: newId(), kind: 'text', text, source: 'device'});
const link = (target: NavigateTarget, label: string): Message => ({id: newId(), kind: 'text', text: 'I can take you there.', source: 'device', link: {target, label}});

export type Working = 'thinking' | 'designing';

/**
 * Answers a message. Anything about an invoice, a client or a page is worked out on this device. Text leaves it in two
 * cases only: a preset help question after the person allowed that, and a look described in a design chat.
 */
export function useAries({chats, currency, knownClients, canDesign, liveOwner, allowHelp, profile}: {
  chats: Chats; currency: DraftCurrency; knownClients: readonly string[]; canDesign: boolean;
  liveOwner: string | null; allowHelp: boolean; profile: BusinessProfile | null;
}) {
  const request = usePlanRequest();
  const [working, setWorking] = useState<Readonly<Record<string, Working>>>({});
  // Pictures are large, so they last for this visit and are not stored with the chat.
  const [pictures, setPictures] = useState<Readonly<Record<string, Background>>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const running = useRef(new Set<AbortController>());
  useEffect(() => {
    const active = running.current;
    return () => { active.forEach(one => one.abort()); active.clear(); };
  }, []);

  /** Closing the sheet or opening another chat lets a request finish; leaving the account ends it. */
  const run = useCallback(async (chat: Chat, kind: Working, work: (signal: AbortSignal) => Promise<void>) => {
    const controller = new AbortController();
    running.current.add(controller);
    setWorking(all => ({...all, [chat.id]: kind}));
    try { await work(controller.signal); } finally {
      running.current.delete(controller);
      if (!controller.signal.aborted) setWorking(({[chat.id]: _done, ...rest}) => rest);
    }
  }, []);

  function design(chat: Chat, look: string) {
    if (working[chat.id]) return;
    void run(chat, 'designing', async signal => {
      try {
        const set = await request('/api/v1/designs/generate', isDesignSet, signal, designBrief(look, profile));
        if (!signal.aborted) chats.add(chat, {id: newId(), kind: 'designs', look, set, index: 0}, {mode: 'design', look});
      } catch (error) {
        // A declined description is forgotten, so the next message starts from the last look that worked.
        if (!signal.aborted && !isAbort(error)) chats.add(chat, {id: newId(), kind: 'problem', text: messageOf(error, 'Designs are unavailable. Try again.'), retry: look}, {mode: 'design'});
      }
    });
  }

  function help(chat: Chat, [question, answer]: readonly [string, string], allowed = allowHelp) {
    if (!liveOwner || !allowed) { chats.add(chat, device(answer)); return; }
    void run(chat, 'thinking', async signal => {
      try {
        const reply = await askAries(liveOwner, question, currency, signal);
        if (!signal.aborted) chats.add(chat, {id: newId(), kind: 'text', text: reply.text, source: 'model'});
      } catch (error) {
        if (!signal.aborted && !isAbort(error)) chats.add(chat, {id: newId(), kind: 'text', text: answer, source: 'device', note: FALLBACK_NOTE[failureOf(error)]});
      }
    });
  }

  function send(chat: Chat, text: string) {
    if (working[chat.id]) return;
    chats.say(chat, text);
    const topic = helpTopic(text);
    if (topic) { help(chat, topic); return; }
    const parsed = parseRequest(text, knownClients);
    // A price or one of the person's own clients means a real invoice, which is drafted here even in a design chat.
    const invoice = parsed.kind === 'draft' && (Number(parsed.unitPrice) > 0 || knownClients.includes(parsed.client));
    if (chat.mode === 'design' && canDesign && !invoice) {
      const fresh = parsed.kind === 'design' && parsed.description.length > 2;
      const look = refineLook(fresh ? '' : chat.look, fresh ? parsed.description : text);
      const problem = describeProblem(look);
      if (problem) chats.add(chat, {id: newId(), kind: 'problem', text: problem, retry: null});
      else if (look.length < 3) chats.add(chat, device(ASK_LOOK));
      else design(chat, look);
      return;
    }
    switch (parsed.kind) {
      case 'draft': chats.add(chat, {id: newId(), kind: 'draft', proposal: parsed, currency, declined: false}); return;
      case 'design': {
        const problem = describeProblem(parsed.description);
        if (!canDesign) chats.add(chat, link('templates', NAVIGATE_LABEL.templates));
        else if (problem) chats.add(chat, {id: newId(), kind: 'problem', text: problem, retry: null});
        else if (parsed.description.length < 3) chats.add(chat, device(ASK_LOOK), {mode: 'design'});
        else chats.add(chat, {id: newId(), kind: 'offer', look: parsed.description});
        return;
      }
      case 'navigate': chats.add(chat, link(parsed.target, parsed.label)); return;
      case 'unknown': chats.add(chat, device(unknown(canDesign)));
    }
  }

  const pictureKey = (message: string, index: number) => `${message}:${index}`;
  /** One picture per template: each is lightened for that template's own colours. Every request counts, so each waits for its button. */
  async function paint(message: string, index: number, spec: TemplateSpec, look: string) {
    const key = pictureKey(message, index), before = pictures[key] ?? NO_BACKGROUND;
    if (before.status === 'loading') return;
    const put = (next: Background) => setPictures(all => ({...all, [key]: next}));
    const controller = new AbortController();
    running.current.add(controller);
    put({status: 'loading'});
    try {
      const reply = await request('/api/v1/designs/background', isBackgroundReply, controller.signal,
        {category: designBrief(look, profile).category, description: look, palette: spec.palette});
      if (controller.signal.aborted) return;
      setRemaining(reply.remaining ?? null);
      put({status: 'ready', image: reply.image});
    } catch (error) {
      if (!controller.signal.aborted && !isAbort(error)) put({status: 'error', message: messageOf(error, 'The background could not be made. Try again.')});
    } finally { running.current.delete(controller); }
  }

  return {
    working: (chat: Chat): Working | null => working[chat.id] ?? null,
    send, design, paint, remaining,
    /** The person just allowed AI help for the preset question they asked. */
    askAgain(chat: Chat, question: string) {
      const topic = helpTopic(question);
      if (topic && !working[chat.id]) help(chat, topic, true);
    },
    picture: (message: string, index: number): Background => pictures[pictureKey(message, index)] ?? NO_BACKGROUND,
    erase: (message: string, index: number) => setPictures(({[pictureKey(message, index)]: _gone, ...rest}) => rest),
  };
}
export type Aries = ReturnType<typeof useAries>;
