import {hasFields, isArrayOf, isInt, isObject, isString} from '../../../lib/api';
import {isUuid} from '../../../lib/personalRecords';
import {readMap, writeMap} from '../../../lib/reminderMap';
import {CHANNELS, type Channel} from '../channels';
import {emptyScope} from '../collection';
import {draftOf, sameDraft, workingOf, type Draft, type Working} from '../planState';
import {firstDraft, ownRule, ownStep} from './ownFlows';
import {LONGEST_STEP} from './ownPlan';

interface SavedStep {day: number; app: Channel; words: string | null}
interface SavedMap {v: 1; steps: SavedStep[]; clients: 'all' | string[]}

const MOST_STEPS = 10, MOST_CLIENTS = 1000;
const APPS: ReadonlySet<unknown> = new Set(CHANNELS.map(({value}) => value));
const isStep = (value: unknown): value is SavedStep => hasFields(value, {
  day: day => isInt(day) && day >= -60 && day <= 120, app: app => APPS.has(app),
  words: words => words === null || (isString(words) && words.trim() !== '' && words.length <= LONGEST_STEP)});
/** Someone can change what is on their device. A map that Vayad couldn't have made isn't used. */
const isSavedMap = (value: unknown): value is SavedMap => isObject(value) && value.v === 1 &&
  isArrayOf(value.steps, isStep) && value.steps.length > 0 && value.steps.length <= MOST_STEPS &&
  value.steps.every(({day}, i, all) => i === 0 || day > all[i - 1]!.day) &&
  (value.clients === 'all' || (isArrayOf(value.clients, isUuid) && value.clients.length <= MOST_CLIENTS));

/** The map as this account left it on this device, or nothing. */
export function savedPlan(owner: string): Working | undefined {
  const saved = readMap(owner);
  if (!isSavedMap(saved)) return undefined;
  const {steps, clients} = saved;
  return workingOf({rule: ownRule(steps.map(({day, app}) => ownStep(day, app))), words: steps.map(({words}) => words), connection_id: null,
    scope: clients === 'all' ? {...emptyScope, all_clients: true} : {...emptyScope, client_ids: clients}});
}

const savedForm = ({rule, scope, words}: Draft): SavedMap => ({v: 1, clients: scope.all_clients ? 'all' : scope.client_ids ?? [],
  steps: rule.steps.map(({schedule, channel}, i) => ({day: schedule.offset_days, app: channel ?? 'email', words: words?.[i] ?? null}))});
/** Keeps the map, and says whether the device could. Nothing is written for a map nobody has touched. */
export function savePlan(owner: string, working: Working): boolean {
  const draft = draftOf(working);
  if (sameDraft(draft, firstDraft()) && readMap(owner) === undefined) return true;
  return writeMap(owner, savedForm(draft));
}
