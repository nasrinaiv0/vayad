import {Check, CloudAlert, CloudUpload, History, LoaderCircle, WifiOff} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {CloudFailure} from './cloudDraft';
import type {useCloudDraft} from './useCloudDraft';

type Cloud = ReturnType<typeof useCloudDraft>;

/** Plain statements of what happened and what keeps the work safe; one way forward each. */
const FAILURE: Record<CloudFailure, string> = {
  session: 'Your session ended. Sign in again to save to the cloud. Your draft is safe on this device.',
  assurance: 'Confirm your sign-in, including two-factor authentication, to save to the cloud.',
  missing: 'The earlier version is not in this account any more. Save your draft as a new one.',
  conflict: 'This draft was changed on another device. Open the latest version, or keep yours as a new draft.',
  invalid: 'Some details can’t be saved. Check line items, discounts, tax and dates, then save again.',
  'too-large': 'This draft is too large to save. Use a smaller logo or shorter text, then save again.',
  unavailable: 'Cloud saving is unavailable right now. Your draft is safe on this device.',
  offline: 'You’re offline. Your draft is safe on this device and saves when you reconnect.',
};

/** Compact header control: the one cloud action, labelled with its true state. */
export function CloudSaveButton({cloud}: {cloud: Cloud}) {
  const {view} = cloud;
  if (view.kind === 'off') return null;
  const busy = view.kind === 'saving' || view.kind === 'opening';
  const saved = view.kind === 'saved';
  const label = view.kind === 'saving' ? 'Saving…' : view.kind === 'opening' ? 'Opening…' : saved ? 'Saved' : view.kind === 'changed' ? 'Save changes' : 'Save to cloud';
  return <button type="button" className={'button secondary cloud-save' + (saved ? ' is-saved' : '')} disabled={busy || saved}
    aria-busy={busy} onClick={() => void cloud.save()}>
    <span className={busy ? 'cloud-spin' : 'cloud-glyph'} aria-hidden="true"><Icon as={busy ? LoaderCircle : saved ? Check : CloudUpload} size={17}/></span>
    <span>{label}</span>
  </button>;
}

/** One status line, plus a recovery card when something needs a decision. */
export function CloudNotice({cloud, onSignIn}: {cloud: Cloud; onSignIn: () => void}) {
  const {view} = cloud;
  if (view.kind === 'off') return null;
  const status = view.kind === 'saved' ? `Saved to cloud · version ${view.version}`
    : view.kind === 'changed' ? `Changes since version ${view.version} are on this device only`
    : view.kind === 'saving' ? 'Saving to cloud…'
    : view.kind === 'opening' ? 'Opening the latest version…'
    : view.kind === 'local' ? 'Not saved to the cloud yet' : '';
  const failure = view.kind === 'failed' ? view.failure : null;
  const conflict = failure === 'conflict' || (cloud.newer && view.kind !== 'failed');
  return <div className="cloud-notice">
    <p className="cloud-line" role="status">{status}{cloud.legacy && <span className="cloud-tag"><Icon as={History} size={13}/>Incomplete history</span>}</p>
    {cloud.legacy && view.kind !== 'saved' && <p className="fine-print">This draft was saved before complete drafts. Only its currency, quantities and prices were kept. Saving starts a new complete draft.</p>}
    {failure && <div className="card cloud-card" role="alert">
      <Icon as={failure === 'offline' ? WifiOff : CloudAlert} size={18}/>
      <p>{FAILURE[failure]}</p>
      <div className="button-row">
        {(failure === 'session' || failure === 'assurance') && <button type="button" className="button secondary" onClick={onSignIn}>Sign in</button>}
        {(failure === 'unavailable' || failure === 'offline') && <button type="button" className="button secondary" onClick={() => void cloud.save()}>Try again</button>}
        {(failure === 'conflict' || failure === 'missing') && <button type="button" className="button secondary" onClick={() => void cloud.save('separate')}>Save as new draft</button>}
        {failure === 'conflict' && <button type="button" className="button secondary" onClick={() => void cloud.openLatest()}>Open latest</button>}
      </div>
    </div>}
    {!failure && conflict && <div className="card cloud-card">
      <Icon as={History} size={18}/><p>A newer version of this draft exists.</p>
      <div className="button-row"><button type="button" className="button secondary" onClick={() => void cloud.openLatest()}>Open latest</button></div>
    </div>}
    {cloud.recovered && <div className="card cloud-card">
      <Icon as={History} size={18}/><p>You’re viewing the latest version. Your unsaved edits are kept.</p>
      <div className="button-row"><button type="button" className="button secondary" onClick={cloud.restoreEdits}>Restore my edits</button></div>
    </div>}
  </div>;
}
