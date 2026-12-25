import {useEffect, useMemo, useState} from 'react';
import {appendChoices, choicePage, clientLabels, emptyOptions, emptyScope, loadOptions, message,
  type Membership, type Options, type Workflow} from './collection';
import type {ChoiceSource, LoadChoices} from './ScopePicker';

interface Resolved { member: Membership; selection: Workflow | null; attempt: number; sandbox: boolean; options: Options }

/** The folders, groups, clients and senders of one business, for the plan that is open. */
export function useWorkspaceOptions(member: Membership | undefined, sandbox: boolean, selection: Workflow | null) {
  const [resolved, setResolved] = useState<Resolved>();
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!member) return undefined;
    const controller = new AbortController();
    setFailure('');
    loadOptions(member, controller.signal, sandbox, selection?.scope ?? emptyScope, selection?.connection_id ?? null)
      .then(options => { if (!controller.signal.aborted) setResolved({member, selection, attempt, sandbox, options}); })
      .catch(error => { if (!controller.signal.aborted) setFailure(message(error)); });
    return () => controller.abort();
  }, [member, attempt, sandbox, selection]);
  // Never reuse a previous revision's choices while a fresh lookup is pending or unavailable.
  const current = (value: Resolved | undefined): value is Resolved => !!value && value.member === member && value.selection === selection &&
    value.attempt === attempt && value.sandbox === sandbox;
  const ready = current(resolved) && !failure;
  const options = ready ? resolved.options : emptyOptions;
  const loadChoices: LoadChoices = async (kind, signal) => {
    const offset = options.next[kind];
    if (!member || !ready || offset === undefined) return;
    const page = await choicePage(member, kind, offset, signal);
    if (signal.aborted) return;
    setResolved(old => current(old) && old.options.next[kind] === offset ? {...old, options: appendChoices(old.options, kind, page)} : old);
  };
  const shown = useMemo(() => ({...options, clients: clientLabels(options.clients)}), [options]);
  const source: ChoiceSource = {options: shown, loadChoices};
  return {ready, options, source, failure, retry: () => retry(n => n + 1)};
}
