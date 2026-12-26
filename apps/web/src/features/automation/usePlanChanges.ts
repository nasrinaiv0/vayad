import {useCallback, useEffect, useMemo, useState, type RefObject} from 'react';
import {copyStep, moveStep, removeStep, type Change, type Plan} from './planModel';
import {draftOf, sameDraft, workingOf, type Draft, type Working} from './planState';
import type {StepCommand} from './StepMenu';
import type {Note} from './UndoNote';
import {startOf, useHistory, useUndoKeys, type Timeline} from './useHistory';

/** Every change to the plan goes through here, so it can be undone, announced and followed on the map. */
export function usePlanChanges({initial, recalled, keep, canvas, busy, onChange}: {
  initial: Draft; canvas: RefObject<HTMLElement | null>; busy: boolean;
  /** The plan as it was before a visit to another page, and where to leave it for the next one. */
  recalled: () => Timeline<Working> | undefined; keep: (plan: Timeline<Working>) => void;
  /** Anything shown for the plan as it was no longer holds. */
  onChange: () => void;
}) {
  const history = useHistory<Working>(() => recalled() ?? startOf(workingOf(initial)));
  const [note, setNote] = useState<Note>();
  const working = history.now, {plan} = working;
  useEffect(() => { keep(history.steps); }, [keep, history.steps]);
  const draft = useMemo(() => draftOf(working), [working]);
  const say = (text: string, undo: boolean) => setNote(old => ({id: (old?.id ?? 0) + 1, text, undo}));
  const closeNote = useCallback(() => setNote(undefined), []);

  /** After a step came, went or moved, the keyboard goes where the eye goes. */
  const focusStep = (key: number | undefined) => requestAnimationFrame(() => {
    const place = canvas.current?.querySelector<HTMLElement>(`[data-step="${key}"]`) ?? canvas.current;
    place?.focus({preventScroll: true});
    place?.scrollIntoView({block: 'nearest', inline: 'nearest'});
  });
  const change = (next: Working) => {
    if (sameDraft(draftOf(next), draft)) return;
    onChange();
    closeNote();
    history.change(next);
  };
  const apply = (result: Change, text = '') => {
    if ('problem' in result) return say(result.problem, false);
    change({...working, plan: result.plan});
    const words = [text, result.note].filter(Boolean).join(' ');
    if (words) say(words, true);
    if (result.key !== undefined) focusStep(result.key);
  };
  const command = (value: StepCommand, index: number, from: Plan = plan) => {
    const {name} = from.rule.steps[index]!;
    if (value === 'copy') return apply(copyStep(from, index), `Copied “${name}”.`);
    if (value !== 'remove') return apply(moveStep(from, index, value === 'earlier' ? -1 : 1), `Moved “${name}” ${value}.`);
    const result = removeStep(from, index);
    if ('problem' in result) return apply(result);
    const {keys} = result.plan;
    return apply({...result, key: keys[Math.min(index, keys.length - 1)]!}, result.note ? '' : `Removed “${name}”.`);
  };
  /** The map shows what went back. The note says it to whoever doesn't see the map. */
  const step = (can: boolean, move: () => void, said: string) => { if (busy || !can) return; onChange(); move(); say(said, false); };
  const undo = () => step(history.canUndo, history.undo, 'Undone.'), redo = () => step(history.canRedo, history.redo, 'Done again.');
  useUndoKeys(undo, redo);
  const reset = (next: Draft) => { onChange(); closeNote(); history.reset(workingOf(next)); };
  return {working, draft, change, apply, command, reset, note, closeNote, undo, redo, canUndo: history.canUndo, canRedo: history.canRedo};
}
