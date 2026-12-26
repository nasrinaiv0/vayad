import {versionKey} from '../../lib/deviceRecords';
import type {Working} from './planState';
import type {Timeline} from './useHistory';

/**
 * The plan someone is trying out, with its undo steps. It stays while Vayad is open, so a visit to
 * another page doesn't lose it. Only a person's own plan is also kept on the device, without the undo steps.
 */
let kept: {session: string; plan: Timeline<Working>} | undefined;

/** Logging out or clearing the records gives an account a new version, so its old plan no longer matches. */
export function planSession(owner: string | null): string | undefined {
  if (!owner) return 'sample';
  try { return owner + '/' + (localStorage.getItem(versionKey(owner)) ?? ''); } catch { return undefined; }
}

export function recallPlan(owner: string | null): Timeline<Working> | undefined {
  return kept && kept.session === planSession(owner) ? kept.plan : undefined;
}

export function keepPlan(owner: string | null, plan: Timeline<Working>): void {
  const session = planSession(owner);
  kept = session === undefined ? undefined : {session, plan};
}

export function forgetPlan(): void { kept = undefined; }
