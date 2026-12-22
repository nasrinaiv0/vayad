import {useEffect, useRef, useState} from 'react';
import {Download} from 'lucide-react';
import {FoxChase} from '../../components/ui/FoxChase';
import {Icon} from '../../components/ui/primitives';
import {ApiError, checkSessionResponse} from '../../lib/api';
import {catalogTemplateFromReference, STANDARD_ID} from '../../lib/catalogTemplate';
import {contentFor} from '../../lib/cloudDrafts';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {exceedsSavedPriceLimit, type Draft} from '../../lib/draft';
import {assertPersonalSession} from '../../lib/personalRecords';
import type {SnapshotFields} from '../../lib/snapshotFields';

interface AndroidPDF {
  choose(): Promise<{ticket?: string; cancelled?: boolean}>;
  save(input: {ticket: string; base64: string}): Promise<void>;
}

function androidPDF(): AndroidPDF | undefined {
  const shell = (window as Window & {Capacitor?: {Plugins?: {VayadPDF?: AndroidPDF}}}).Capacitor;
  const plugin = shell?.Plugins?.VayadPDF;
  return typeof plugin?.choose === 'function' && typeof plugin.save === 'function' ? plugin : undefined;
}

type Verify = () => Promise<string>;

async function saveAndroidPdf(bridge:AndroidPDF, file:Blob, signal:AbortSignal, verify:Verify) {
  if (file.size > 12 * 1024 * 1024) throw new ApiError('PDF too large',413);
  // No invoice bytes in the picker call or in Android's saved activity state.
  const {ticket,cancelled} = await bridge.choose();
  if (cancelled) return false;
  if (!ticket) throw new ApiError('File unavailable', 502);
  signal.throwIfAborted();
  const base64 = await new Promise<string>((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
  await verify();
  await bridge.save({ticket,base64});
  return true;
}

function downloadFailure(error: unknown): string {
  switch (error instanceof ApiError ? error.status : 0) {
    case 401: return 'Sign in again to download your draft.';
    case 403: return 'Check your account’s access to this design or choose a free template.';
    case 413: return 'This draft is too large to download. Reduce the number of items and retry.';
    case 422: return 'The PDF could not be created with this text or layout. Check the fields and try again.';
    default: return 'PDF unavailable. Try again.';
  }
}

/** The PDF endpoint renders the same canonical content as a save, without storing a revision. */
async function exportDraftPdf(path: string, draft: Draft, fields: SnapshotFields, signal: AbortSignal, verify:Verify) {
  const token = await verify();
  const response = await fetch(path, {
    method: 'POST', signal, cache: 'no-store', mode: 'same-origin', redirect: 'error', credentials: 'omit',
    headers: {Authorization: 'Bearer ' + token, 'X-Vayad-Workspace': 'personal', 'Content-Type': 'application/json', Accept: 'application/pdf'},
    body: JSON.stringify(contentFor(draft, fields)),
  });
  checkSessionResponse(response, token, signal);
  if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/pdf') {
    throw new ApiError('PDF unavailable', response.status);
  }
  const file = await response.blob();
  if (await file.slice(0, 5).text() !== '%PDF-' || !(await file.slice(-1024).text()).trimEnd().endsWith('%%EOF')) {
    throw new ApiError('Incomplete PDF', 502);
  }
  await verify();
  return file;
}

function browserDownload(file:Blob) {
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

export function DraftPdfDownload({owner, draft, fields, primary = false}: {owner: string; draft: Draft; fields: SnapshotFields; primary?: boolean}) {
  const {assertCurrent} = useDeviceRecords();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<'saved' | 'started' | null>(null);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), [owner]);
  const presentation = fields.presentation;
  const template = catalogTemplateFromReference(presentation?.catalog_template);
  const native = androidPDF();
  const unavailable = 'Capacitor' in window ? !native : !('download' in HTMLAnchorElement.prototype);
  if (unavailable || exceedsSavedPriceLimit(draft) || presentation?.design ||
      (presentation?.catalog_template && !template)) return null;

  async function download() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const path = '/api/v1/templates/' + (template?.id ?? STANDARD_ID) + '/draft.pdf?orientation=' + (template?.orientation ?? 'portrait');
      // Keep the initiating version through generation and the system picker.
      const verify = async () => {
        const token = await assertPersonalSession(owner,controller.signal);
        assertCurrent();
        return token;
      };
      const file = await exportDraftPdf(path, draft, fields, controller.signal, verify);
      window.clearTimeout(timer);
      if (native) {
        if (await saveAndroidPdf(native,file,controller.signal,verify)) setResult('saved');
      } else {
        browserDownload(file);
        // Browsers confirm the handoff to Downloads, not the user's final file selection.
        setResult('started');
      }
    } catch (cause) {
      setError(downloadFailure(cause));
    } finally {
      window.clearTimeout(timer);
      operation.current = null;
      setBusy(false);
    }
  }

  return <div>
    <button type="button" className={primary ? 'button primary block' : 'link-button'} disabled={busy} onClick={() => void download()}>
      <Icon as={Download} size={16}/>{busy ? 'Preparing PDF…' : 'Download draft PDF'}
    </button>
    {error ? <p role="alert" className="field-hint">{error}</p>
      : result ? <div role="status" className="field-hint draft-save-state">
        {primary && <FoxChase moment="success"/>}
        {result === 'saved' ? 'PDF saved.' : 'Download started.'}
      </div>
      : <p className="fine-print">Vayad processes your draft to create the PDF.</p>}
  </div>;
}
