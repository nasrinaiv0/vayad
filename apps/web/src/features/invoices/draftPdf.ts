import {ApiError, checkSessionResponse} from '../../lib/api';
import {catalogTemplateFromReference, STANDARD_ID} from '../../lib/catalogTemplate';
import {contentFor} from '../../lib/cloudDrafts';
import type {Draft} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';

interface AndroidPDF {
  choose(input: {title: string}): Promise<{ticket?: string; cancelled?: boolean}>;
  save(input: {ticket: string; base64: string}): Promise<void>;
}

/** The Android app saves files through its own window, because its web page cannot download. */
export function androidPDF(): AndroidPDF | undefined {
  const shell = (window as Window & {Capacitor?: {Plugins?: {VayadPDF?: AndroidPDF}}}).Capacitor;
  const plugin = shell?.Plugins?.VayadPDF;
  return typeof plugin?.choose === 'function' && typeof plugin.save === 'function' ? plugin : undefined;
}
export const inApp = () => 'Capacitor' in window;

/** Checks the person and the device's records, and answers with the current session. */
export type Verify = () => Promise<string>;

/** Whether this device and this draft can have a PDF at all. An older record lacks the details a page needs. */
export function canMakePdf(fields: SnapshotFields): boolean {
  const reference = fields.presentation?.catalog_template;
  const saves = inApp() ? androidPDF() !== undefined : 'download' in HTMLAnchorElement.prototype;
  return saves && (!reference || catalogTemplateFromReference(reference) !== null);
}

/** Named after the invoice's number, so it is easy to find again. `file_name` in invoice_words.py names the attachment the same way. */
export function documentName(fields: Pick<SnapshotFields, 'draft_number'>): string {
  const number = (fields.draft_number ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return number ? `invoice-${number}` : 'invoice';
}
export const pdfName = (fields: Pick<SnapshotFields, 'draft_number'>): string => documentName(fields) + '.pdf';

/** The service draws the same content as a save would hold, without storing it. */
export async function makePdf(draft: Draft, fields: SnapshotFields, signal: AbortSignal, verify: Verify): Promise<File> {
  const template = catalogTemplateFromReference(fields.presentation?.catalog_template);
  const path = '/api/v1/templates/' + (template?.id ?? STANDARD_ID) + '/draft.pdf?orientation=' + (template?.orientation ?? 'portrait');
  const token = await verify();
  const response = await fetch(path, {
    method: 'POST', signal, cache: 'no-store', mode: 'same-origin', redirect: 'error', credentials: 'omit',
    headers: {Authorization: 'Bearer ' + token, 'X-Vayad-Workspace': 'personal', 'Content-Type': 'application/json', Accept: 'application/pdf'},
    body: JSON.stringify(contentFor(draft, fields)),
  });
  checkSessionResponse(response, token, signal);
  const file = await readPdf(response, pdfName(fields));
  await verify();
  return file;
}

/** The same attachment checks apply to Standard guest PDFs and signed-in invoices. */
export async function readPdf(response: Response, name: string): Promise<File> {
  if (response.status !== 200 || response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/pdf') {
    throw new ApiError('PDF unavailable', response.status);
  }
  const file = await response.blob();
  if (await file.slice(0, 5).text() !== '%PDF-' || !(await file.slice(-1024).text()).trimEnd().endsWith('%%EOF')) {
    throw new ApiError('Incomplete PDF', 502);
  }
  return new File([file], name, {type: 'application/pdf'});
}

/** True when the file was written, false when the person closed the file window. */
export async function saveOnAndroid(bridge: AndroidPDF, file: File, signal: AbortSignal, verify: () => Promise<unknown> | void): Promise<boolean> {
  if (file.size > 12 * 1024 * 1024) throw new ApiError('PDF too large', 413);
  // Only the name goes to the file window. No invoice content reaches it or Android's saved activity state.
  const {ticket, cancelled} = await bridge.choose({title: file.name});
  if (cancelled) return false;
  if (!ticket) throw new ApiError('File unavailable', 502);
  signal.throwIfAborted();
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  await verify();
  await bridge.save({ticket, base64});
  return true;
}

export function browserDownload(file: File) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(file);
  try {
    link.href = url;
    link.download = file.name;
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Only phones and tablets offer other apps for a file. On a computer a download is what people expect. */
export function sharesFiles(file: File): boolean {
  return matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function' && navigator.canShare({files: [file]});
}

export function pdfFailure(error: unknown): string {
  switch (error instanceof ApiError ? error.status : 0) {
    case 401: return 'Sign in again to get your PDF.';
    case 403: return 'Check your account’s access to this design or choose a free template.';
    case 413: return 'This invoice is too large for a PDF. Reduce the number of items and try again.';
    case 422: return 'The PDF could not be created with this text or layout. Check the fields and try again.';
    default: return 'PDF unavailable. Try again.';
  }
}
