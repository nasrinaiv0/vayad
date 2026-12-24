import {useCallback, useEffect, useLayoutEffect, useRef} from 'react';
import type {Chat} from './model';

const NEAR_END_PX = 48;

/**
 * Keeps the conversation where the person is reading: a new message or answer brings the latest question to the top
 * (or the end into view when all of it fits), and the keyboard opening never hides the end of the chat.
 */
export function useChatScroll(chat: Chat, working: boolean, foot: HTMLElement | null): (element: HTMLElement | null) => void {
  const log = useRef<HTMLElement | null>(null);
  const atEnd = useRef(true);
  const set = useCallback((element: HTMLElement | null) => { log.current = element; }, []);

  useLayoutEffect(() => {
    const element = log.current;
    if (!element) return;
    const last = [...element.querySelectorAll<HTMLElement>('.chat-person')].at(-1);
    const end = element.scrollHeight - element.clientHeight;
    const pad = parseFloat(getComputedStyle(element).paddingTop) || 0;
    element.scrollTop = last ? Math.min(end, last.offsetTop - pad) : 0;
    atEnd.current = end - element.scrollTop < NEAR_END_PX;
  }, [chat.id, chat.messages.length, working]);

  useEffect(() => {
    const element = log.current;
    if (!element) return undefined;
    const onScroll = () => { atEnd.current = element.scrollHeight - element.clientHeight - element.scrollTop < NEAR_END_PX; };
    const observer = new ResizeObserver(() => { if (atEnd.current) element.scrollTop = element.scrollHeight; });
    element.addEventListener('scroll', onScroll, {passive: true});
    observer.observe(element);
    if (foot) observer.observe(foot);
    return () => { observer.disconnect(); element.removeEventListener('scroll', onScroll); };
  }, [foot]);
  return set;
}
