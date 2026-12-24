import {useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent} from 'react';

export const MAX_MESSAGE = 500;
/** Browsers without `field-sizing` need the height set by hand for the field to grow with each line. */
const GROWS = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');

/**
 * A message field where Enter always writes another line. Only the form's Send button sends (owner direction),
 * so a half-written message can never leave by accident.
 */
export function useMessageField(onSend: (text: string) => void, {limit = MAX_MESSAGE, blocked = false}: {limit?: number; blocked?: boolean} = {}) {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const empty = value.trim().length === 0;

  useLayoutEffect(() => {
    const field = ref.current;
    if (GROWS || !field) return;
    field.style.height = 'auto';
    field.style.height = field.scrollHeight + 'px';
  }, [value]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (empty || blocked) return;
    onSend(value.trim().slice(0, limit));
    setValue('');
  }

  return {
    value, setValue, empty, submit, ref,
    field: {
      ref, value, rows: 1, maxLength: limit, autoComplete: 'off', enterKeyHint: 'enter', spellCheck: true,
      onChange: (event: ChangeEvent<HTMLTextAreaElement>) => setValue(event.target.value),
    },
  } as const;
}
