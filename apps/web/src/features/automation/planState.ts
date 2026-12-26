import type {Rule, Scope} from './collection';
import type {Plan} from './planModel';
import {planOf} from './planModel';

/** What is saved: the rule, who it is for and who sends it. */
export interface Draft { rule: Rule; scope: Scope; connection_id: string | null }
/** What is being edited: the same, with a number for each step so the map can follow it. */
export interface Working { plan: Plan; scope: Scope; connection_id: string | null }

export const workingOf = ({rule, scope, connection_id}: Draft): Working => ({plan: planOf(rule), scope, connection_id});
export const draftOf = ({plan, scope, connection_id}: Working): Draft => ({rule: plan.rule, scope, connection_id});

export function sameDraft(a: Draft, b: Draft): boolean {
  // Folder and recipient order have no effect on enrollment. The order of steps and checks does.
  const same = (left: readonly string[] = [], right: readonly string[] = []) => {
    const ids = new Set(left);
    return ids.size === right.length && right.every(id => ids.has(id));
  };
  return a.connection_id === b.connection_id && a.scope.all_clients === b.scope.all_clients &&
    a.scope.all_folders === b.scope.all_folders && same(a.scope.client_ids, b.scope.client_ids) &&
    same(a.scope.client_group_ids, b.scope.client_group_ids) && same(a.scope.folder_ids, b.scope.folder_ids) &&
    (a.rule === b.rule || JSON.stringify(a.rule) === JSON.stringify(b.rule));
}
