import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useDraft, type Draft} from '../../lib/draft';
import {isDraftLogo} from '../../lib/draftLogo';
import {useProfile, type BusinessProfile} from '../../lib/profile';
import {useWorkspaceData} from '../../lib/workspace';
import {privateStorageConfigured} from '../account/privateWorkspace';
import {carriedFrom, contentFor, contentKey, failureFor, openComplete, readLatest, requestKey, saveCompleteDraft,
  type Capture, type CloudFailure} from './cloudDraft';

/** Failures after which the same request can never succeed: the next attempt needs a new UUID. */
const FINAL: readonly CloudFailure[] = ['conflict', 'missing', 'invalid', 'too-large'];
const MAX_LOGO_CHARS = 400_000;

export type CloudView =
  | {kind: 'off'}
  | {kind: 'local'}
  | {kind: 'changed'; version: number}
  | {kind: 'saving'}
  | {kind: 'opening'}
  | {kind: 'saved'; version: number}
  | {kind: 'failed'; failure: CloudFailure};

type Phase = {kind: 'idle'} | {kind: 'saving'} | {kind: 'opening'} | {kind: 'failed'; failure: CloudFailure};

/** Sender and branding for a draft's first cloud save. Kept out of telemetry and design requests. */
export function captureFrom(profile: BusinessProfile | null, draftSender: string, draftLogo: string): Capture {
  const name = profile?.name || draftSender;
  const logo = profile?.logo || draftLogo;
  const sender = profile ? {name, email: profile.email, phone: profile.phone, address: profile.address, website: profile.website, tax_id: profile.taxId}
    : name ? {name} : undefined;
  const presentation = profile?.design || logo || name ? {
    ...(name ? {sender_label: name} : {}),
    ...(profile?.tagline ? {tagline: profile.tagline} : {}),
    ...(profile?.design ? {design: profile.design} : {}),
    ...(logo && logo.length <= MAX_LOGO_CHARS && isDraftLogo(logo) ? {logo_png: logo} : {}),
  } : undefined;
  return {...(sender ? {sender} : {}), ...(presentation ? {presentation} : {})};
}

/**
 * Cloud saving for the open draft. Saves are explicit; the status never says "saved" before the
 * service confirms. Requests belong to `owner`: the provider remounts per account, which aborts them.
 */
export function useCloudDraft(owner: string | null, personalBranding: boolean) {
  const {draft, linkCloud, replace, draftSender, draftLogo} = useDraft();
  const {capabilities} = useWorkspaceData();
  const {state: profileState} = useProfile();
  const profile = profileState.status === 'ready' ? profileState.profile : null;
  const enabled = !!owner && privateStorageConfigured && capabilities?.complete_drafts_configured === true;
  const [phase, setPhase] = useState<Phase>({kind: 'idle'});
  const [recovered, setRecovered] = useState<Draft | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const capture = useMemo(() => personalBranding ? captureFrom(profile, draftSender, draftLogo) : {}, [personalBranding, profile, draftSender, draftLogo]);
  const link = draft.cloud;
  const previous = link?.baseId ?? null;
  const key = useMemo(() => contentKey(contentFor(draft, capture, previous)), [draft, capture, previous]);

  const save = useCallback(async (mode: 'revision' | 'separate' = 'revision') => {
    if (!enabled || !owner) return;
    const body = contentFor(draft, capture, mode === 'separate' ? null : previous);
    const request = requestKey(body);
    // Same request as an unconfirmed attempt: reuse its UUID so the service replays rather than duplicates.
    const id = link?.pendingId && link.pendingKey === request ? link.pendingId : crypto.randomUUID();
    linkCloud({pendingId: id, pendingKey: request});
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setPhase({kind: 'saving'});
    try {
      const saved = await saveCompleteDraft(owner, id, body, current.signal);
      if (current.signal.aborted) return;
      linkCloud({baseId: id, version: saved.snapshot.version, savedKey: contentKey(body), pendingId: null, pendingKey: null, legacyId: null, nextId: null},
        carriedFrom(body));
      setPhase({kind: 'idle'});
    } catch (error) {
      if (current.signal.aborted) return;
      const failure = failureFor(error);
      if (FINAL.includes(failure)) linkCloud({pendingId: null, pendingKey: null});
      setPhase({kind: 'failed', failure});
    }
  }, [enabled, owner, draft, capture, previous, link, linkCloud]);

  /** Moves to the newest revision; the edits that were not saved stay recoverable. */
  const openLatest = useCallback(async () => {
    if (!enabled || !owner || !link?.baseId) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setPhase({kind: 'opening'});
    try {
      const latest = await readLatest(owner, link.baseId, current.signal);
      if (current.signal.aborted) return;
      setRecovered(draft);
      replace(openComplete(latest.id, latest.draft));
      setPhase({kind: 'idle'});
    } catch (error) {
      if (!current.signal.aborted) setPhase({kind: 'failed', failure: failureFor(error)});
    }
  }, [enabled, owner, link, draft, replace]);

  /** Puts the unsent edits back on top of the latest revision (the next save appends to it). */
  const restoreEdits = useCallback(() => {
    if (!recovered) return;
    replace({...recovered, cloud: draft.cloud});
    setRecovered(null);
  }, [recovered, draft.cloud, replace]);

  // Back online after an offline failure: send the same request again.
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; }, [save]);
  const offline = phase.kind === 'failed' && phase.failure === 'offline';
  useEffect(() => {
    if (!offline) return undefined;
    const retry = () => void saveRef.current();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [offline]);

  const view: CloudView = !enabled ? {kind: 'off'}
    : phase.kind === 'saving' ? {kind: 'saving'}
    : phase.kind === 'opening' ? {kind: 'opening'}
    : phase.kind === 'failed' ? {kind: 'failed', failure: phase.failure}
    : link?.savedKey === key && link.version !== null ? {kind: 'saved', version: link.version}
    : link?.version ? {kind: 'changed', version: link.version}
    : {kind: 'local'};

  return {
    view, save, openLatest, restoreEdits,
    recovered: recovered !== null,
    legacy: link?.legacyId != null,
    newer: link?.nextId != null,
    dismiss: useCallback(() => setPhase({kind: 'idle'}), []),
  };
}
