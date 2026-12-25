import {useLayoutEffect, useRef, type FormEvent} from 'react';
import {Square} from 'lucide-react';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {EdgeBlur} from '../../components/ui/EdgeBlur';
import {PLAIN_GLASS, useGlass} from '../../components/ui/glass';
import {Icon} from '../../components/ui/primitives';
import {useMessageField} from '../../components/ui/useMessageField';
import {DesignNotice} from './AnswerCard';
import {MAX_LOOK} from './cards';
import {MAX_ASK} from './model';

const finePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

/** Where the person writes. Each chat keeps its own unfinished message, also while the sheet is closed. */
export function ChatBar({chat, design, working, measure, onSend, onStop}: {
  chat: string; design: boolean; working: boolean; measure: (element: HTMLElement | null) => void; onSend: (text: string) => void; onStop: () => void;
}) {
  const {value, setValue, empty, submit, field, ref} = useMessageField(onSend, {blocked: working, limit: design ? MAX_LOOK : MAX_ASK});
  const bar = useGlass(PLAIN_GLASS);
  const unfinished = useRef(new Map<string, string>());
  const shown = useRef(chat);

  useLayoutEffect(() => {
    if (shown.current === chat) return;
    unfinished.current.set(shown.current, value);
    shown.current = chat;
    setValue(unfinished.current.get(chat) ?? '');
    if (finePointer()) ref.current?.focus();
  }, [chat, value, setValue, ref]);

  function send(event: FormEvent) {
    submit(event);
    // The button that was pressed leaves the page while Aries works, so the focus goes back to the field.
    ref.current?.focus({preventScroll: true});
  }

  return <div className="chat-foot" ref={measure}>
    <EdgeBlur/>
    <form ref={bar} className="chat-bar" onSubmit={send} aria-label="Message Aries">
      <textarea {...field} className="chat-field" data-autofocus={finePointer() ? '' : undefined}
        aria-label="Message" placeholder={design ? 'Colors, mood or what to change…' : 'Ask Aries…'}/>
      {/* The keys keep these two apart. As one element, a press on Stop would become a press on Send. */}
      {working ? <button key="stop" type="button" className="composer-round chat-stop" aria-label="Stop" onClick={onStop}><Icon as={Square} size={16}/></button>
        : <button key="send" type="submit" className="composer-round composer-send" aria-label="Send" disabled={empty}><DispatchMark mode="plane"/></button>}
    </form>
    {design && <DesignNotice/>}
  </div>;
}
