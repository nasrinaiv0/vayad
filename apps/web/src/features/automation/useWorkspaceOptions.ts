import {useEffect, useMemo, useState} from 'react';
import {appendChoices, choicePage, clientLabels, emptyOptions, loadOptions, message, waitingOptions,
  type Membership, type Options, type Place, type Scope, type Workflow} from './collection';
import type {ChoiceSource, LoadChoices} from './ScopePicker';

interface Resolved { place: Place; selection: Workflow | null; attempt: number; sandbox: boolean; options: Options }

/**
 * The folders, groups, clients and senders of the business that is open, or the person's own clients when none is.
 * `start` is who the plan was for when it was opened, so their names are known too.
 */
export function useWorkspaceOptions(member: Membership | undefined, owner: string | null, sandbox: boolean, selection: Workflow | null, start: Scope) {
  const place = useMemo<Place | undefined>(() => member ?? (owner ? {id: null, owner, manage: false} : undefined), [member, owner]);
  const [resolved, setResolved] = useState<Resolved>();
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!place) return undefined;
    const controller = new AbortController();
    setFailure('');
    loadOptions(place, controller.signal, sandbox, selection?.scope ?? start, selection?.connection_id ?? null)
      .then(options => { if (!controller.signal.aborted) setResolved({place, selection, attempt, sandbox, options}); })
      .catch(error => { if (!controller.signal.aborted) setFailure(message(error)); });
    return () => controller.abort();
  }, [place, attempt, sandbox, selection, start]);
  // Never reuse a previous revision's choices while a fresh lookup is pending or unavailable.
  const current = (value: Resolved | undefined): value is Resolved => !!value && value.place === place && value.selection === selection &&
    value.attempt === attempt && value.sandbox === sandbox;
  const ready = current(resolved) && !failure;
  const options = ready ? resolved.options : place && !failure ? waitingOptions : emptyOptions;
  const loadChoices: LoadChoices = async (kind, signal) => {
    const offset = options.next[kind];
    if (!place || !ready || offset === undefined) return;
    const page = await choicePage(place, kind, offset, signal);
    if (signal.aborted) return;
    setResolved(old => current(old) && old.options.next[kind] === offset ? {...old, options: appendChoices(old.options, kind, page)} : old);
  };
  const shown = useMemo(() => ({...options, clients: clientLabels(options.clients)}), [options]);
  const source: ChoiceSource = {options: shown, loadChoices, whose: member ? 'business' : owner ? 'own' : 'nobody'};
  return {ready, options, source, failure, retry: () => retry(n => n + 1)};
}
