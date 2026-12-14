import {useEffect, useRef, useState} from 'react';
import {Download} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {ApiError} from '../../lib/api';
import {catalogTemplateFromReference} from '../../lib/catalogTemplate';
import {contentFor} from '../../lib/cloudDrafts';
import type {Draft} from '../../lib/draft';
import {assertPersonalSession} from '../../lib/personalRecords';
import type {SnapshotFields} from '../../lib/snapshotFields';

function downloadFailure(error: unknown): string {
  switch (error instanceof ApiError ? error.status : 0) {
    case 401: return 'Sign in again to download your draft.';
    case 403: return 'Check your account’s access to this design or choose a free template.';
    case 413: return 'This draft is too large to download. Use browser print instead.';
    case 422: return 'Use browser print to keep this text or layout.';
    default: return 'PDF unavailable. Try again or use browser print.';
  }
}

/** The PDF endpoint renders the same canonical content as a save, without storing a revision. */
async function exportDraftPdf(owner: string, path: string, draft: Draft, fields: SnapshotFields, signal: AbortSignal) {
  const token = await assertPersonalSession(owner, signal);
  const response = await fetch(path, {
    method: 'POST', signal, cache: 'no-store', mode: 'same-origin', redirect: 'error',
    headers: {Authorization: 'Bearer ' + token, 'X-Vayad-Workspace': 'personal', 'Content-Type': 'application/json', Accept: 'application/pdf'},
    body: JSON.stringify(contentFor(draft, fields)),
  });
  if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/pdf') {
    throw new ApiError('PDF unavailable', response.status);
  }
  const file = await response.blob();
  if (await file.slice(0, 5).text() !== '%PDF-' || !(await file.slice(-1024).text()).trimEnd().endsWith('%%EOF')) {
    throw new ApiError('Incomplete PDF', 502);
  }
  await assertPersonalSession(owner, signal);
  signal.throwIfAborted();
  const link = document.createElement('a');
  const url = URL.createObjectURL(file);
  try {
    link.href = url;
    link.download = 'vayad-draft.pdf';
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function DraftPdfDownload({owner, draft, fields}: {owner: string; draft: Draft; fields: SnapshotFields}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), [owner]);
  const presentation = fields.presentation;
  const template = catalogTemplateFromReference(presentation?.catalog_template);
  // Native file handling needs a tested secure bridge. Custom vector layouts stay in the browser.
  if ('Capacitor' in window || !('download' in HTMLAnchorElement.prototype) || presentation?.design ||
      (presentation?.catalog_template && !template)) return null;

  async function download() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    setBusy(true);
    setError('');
    try {
      const path = '/api/v1/templates/' + (template?.id ?? 'VAY-001') + '/draft.pdf?orientation=' + (template?.orientation ?? 'portrait');
      await exportDraftPdf(owner, path, draft, fields, controller.signal);
    } catch (cause) {
      setError(downloadFailure(cause));
    } finally {
      window.clearTimeout(timer);
      operation.current = null;
      setBusy(false);
    }
  }

  return <div>
    <button type="button" className="link-button" disabled={busy} onClick={() => void download()}>
      <Icon as={Download} size={16}/>{busy ? 'Preparing PDF…' : 'Download draft PDF'}
    </button>
    {error ? <p role="alert" className="field-hint">{error}</p>
      : <p className="fine-print">Vayad processes your draft to create the PDF.</p>}
  </div>;
}
