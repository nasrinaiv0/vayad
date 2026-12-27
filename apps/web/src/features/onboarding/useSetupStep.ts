import {useState} from 'react';
import {leaveSteps, navigate, parseRoute, previousView, useHash} from '../../lib/router';

/**
 * Every step of the setup has its own place in the browser's history. The browser's Back, the phone's Back and the
 * button on the page all go back one step, and a reload stays on the step.
 */
export function useSetupStep<Step extends string>({steps, first, allowed}: {
  steps: readonly Step[]; first: Step;
  /** False for a step that needs an answer from an earlier one. An old address can still ask for it. */
  allowed: (step: Step) => boolean;
}) {
  const route = parseRoute(useHash());
  const asked = route.view === 'welcome' ? steps.find(step => step === route.step) : undefined;
  const [leaving, setLeaving] = useState<Step | null>(null);
  const step = leaving ?? (asked && allowed(asked) ? asked : first);
  const index = steps.indexOf(step);
  const [turn, setTurn] = useState({index, direction: 1});
  if (turn.index !== index) setTurn({index, direction: index > turn.index ? 1 : -1});

  /** Goes on from the page the setup was opened from, so its steps don't come back afterwards. */
  function leave(then: () => void) {
    setLeaving(step);
    leaveSteps(then);
  }
  return {
    step, index, direction: turn.direction, leave,
    forward() {
      const next = steps[index + 1];
      if (next) navigate({view: 'welcome', step: next});
    },
    back(close: () => void) {
      const before = steps[index - 1];
      if (previousView() === 'welcome') window.history.back();
      else if (before) navigate({view: 'welcome', step: before}, {replace: true, retainOrigin: true});
      else leave(close);
    },
  };
}
