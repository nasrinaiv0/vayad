import {useCallback, useEffect, useRef, useState} from 'react';
import type {components} from '../../schema';
import {ApiError, hasFields, isAbort, isString, type Guard} from '../../lib/api';
import {contentFor} from '../../lib/cloudDrafts';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {DraftReplacedError, type Draft} from '../../lib/draft';
import {usePlanRequest} from '../../lib/planRequest';
import type {SnapshotFields} from '../../lib/snapshotFields';

type Envelope = components['schemas']['EmailPreview'];
type Receipt = components['schemas']['EmailReceipt'];

export type Preview = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; envelope: Envelope};
export type Delivery = {status: 'editing'} | {status: 'sending'} | {status: 'error'; message: string}
  | {status: 'unconfirmed'; message: string} | {status: 'accepted'; to: string; request: components['schemas']['EmailRequest']};

const PICTURE = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;
const arePictures = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(page => isString(page) && PICTURE.test(page));
const isEnvelope: Guard<Envelope> = (v): v is Envelope =>
  hasFields(v, {sender: isString, address: isString, reply_to: isString, subject: isString, attachment: isString, pages: arePictures});
const isReceipt: Guard<Receipt> = (v): v is Receipt => hasFields(v, {status: s => s === 'accepted', to: isString});

const UNCONFIRMED = 'We couldn’t confirm that the email was sent. Try again: the same email won’t be sent twice.';
const CHECK_FIRST = 'We couldn’t confirm that the email was sent. Check your Sent folder, or ask your client, before you send it again.';

function failure(error: unknown): string {
  if (error instanceof DraftReplacedError) return 'This invoice changed in another tab. Nothing was sent. Reload to use the latest version.';
  if (!(error instanceof ApiError)) return UNCONFIRMED;
  if (error.status === 401) return 'Sign in again to email this invoice. Nothing was sent.';
  if (error.status === 403) return 'Emailing invoices is part of Premium. Nothing was sent.';
  if (error.status === 413) return 'This invoice is too large to email. Nothing was sent.';
  // Status 0 is a lost connection: the service may already have the message.
  return error.status === 0 ? UNCONFIRMED : error.message;
}

const sender = (from: string | null) => from === null ? {} : {mailbox_id: from};

/** The site's security policy shows blob: pictures only, so each page gets an object URL while the sheet is open. */
export function usePictures(pages: readonly string[]): readonly string[] {
  const [urls, setUrls] = useState<readonly string[]>([]);
  useEffect(() => {
    const made = pages.flatMap(page => {
      const [, type, data] = PICTURE.exec(page) ?? [];
      return type && data ? [URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type}))] : [];
    });
    setUrls(made);
    return () => made.forEach(url => URL.revokeObjectURL(url));
  }, [pages]);
  return urls;
}

/** A mail server can't tell whether it has seen a message before, so only the person can decide to send again. */
const isUnknown = (error: unknown) => error instanceof ApiError ? error.status === 0 || error.status === 502 : !(error instanceof DraftReplacedError);

/** The send numbers for one invoice. The current one outlives the sheet; `next` starts a new, deliberate message. */
export interface SendNumber { current: string; next: () => string }

/**
 * Reads what the client will see, then sends one confirmed message. Retrying keeps the same number, so
 * an unknown result can never send the same message twice. `from` is a mailbox, null for Vayad's own
 * address, or undefined while that isn't known yet.
 */
export function useDraftEmail({draft, fields, from, number, assertDocument}: {
  draft: Draft; fields: SnapshotFields; from: string | null | undefined; number: SendNumber; assertDocument: () => void;
}) {
  const request = usePlanRequest();
  const {assertCurrent} = useDeviceRecords();
  // The person reviews one version. The content stays as it was when the sheet opened.
  const [content] = useState(() => contentFor(draft, fields));
  const [preview, setPreview] = useState<Preview>({status: 'loading'});
  const [delivery, setDelivery] = useState<Delivery>({status: 'editing'});
  const [attempt, setAttempt] = useState(0);
  const sending = useRef(false);

  useEffect(() => {
    setPreview({status: 'loading'});
    setDelivery({status: 'editing'});
    if (from === undefined) return undefined;
    const controller = new AbortController();
    request('/api/v1/draft/email/preview', isEnvelope, controller.signal, {draft: content, ...sender(from)})
      .then(envelope => { if (!controller.signal.aborted) setPreview({status: 'ready', envelope}); })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setPreview({status: 'error', message: error instanceof ApiError && [404, 409, 422].includes(error.status) ? error.message : 'Email is unavailable right now. Try again.'});
      });
    return () => controller.abort();
  }, [request, content, from, attempt]);

  const again = delivery.status === 'unconfirmed';
  const send = useCallback(async (to: string, message: string) => {
    if (sending.current || from === undefined) return;
    sending.current = true;
    setDelivery({status: 'sending'});
    try {
      assertCurrent();
      assertDocument();
      // Never cancelled: the service may already be sending when the page changes.
      const email = {draft: content, ...sender(from), to, message, send_id: again ? number.next() : number.current};
      const receipt = await request('/api/v1/draft/email', isReceipt, new AbortController().signal, email);
      setDelivery({status: 'accepted', to: receipt.to, request: email});
    } catch (error) {
      setDelivery(from !== null && isUnknown(error) ? {status: 'unconfirmed', message: CHECK_FIRST} : {status: 'error', message: failure(error)});
    } finally {
      sending.current = false;
    }
  }, [request, assertCurrent, assertDocument, content, from, again, number]);

  return {preview, delivery, send, retryPreview: () => setAttempt(n => n + 1)};
}
