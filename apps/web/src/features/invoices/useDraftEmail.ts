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
export type Delivery = {status: 'editing'} | {status: 'sending'} | {status: 'error'; message: string} | {status: 'accepted'; to: string};

const PICTURE = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/;
const arePictures = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(page => isString(page) && PICTURE.test(page));
const isEnvelope: Guard<Envelope> = (v): v is Envelope =>
  hasFields(v, {sender: isString, reply_to: isString, subject: isString, attachment: isString, pages: arePictures});
const isReceipt: Guard<Receipt> = (v): v is Receipt => hasFields(v, {status: s => s === 'accepted', to: isString});

const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
/** The service applies the same rule. */
export const isAddress = (value: string) => value.length <= 254 && ADDRESS.test(value);

const UNCONFIRMED = 'We couldn’t confirm that the email was sent. Try again: the same email won’t be sent twice.';

function failure(error: unknown): string {
  if (error instanceof DraftReplacedError) return 'This draft changed in another tab. Nothing was sent. Reload to use the latest version.';
  if (!(error instanceof ApiError)) return UNCONFIRMED;
  if (error.status === 401) return 'Sign in again to email this invoice. Nothing was sent.';
  if (error.status === 403) return 'Emailing invoices is part of Premium. Nothing was sent.';
  if (error.status === 413) return 'This invoice is too large to email. Nothing was sent.';
  // Status 0 is a lost connection: the service may already have the message.
  return error.status === 0 ? UNCONFIRMED : error.message;
}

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

/**
 * Reads what the client will see, then sends one confirmed message. `sendId` outlives the sheet, so
 * retrying after an unknown result can never send the same message twice.
 */
export function useDraftEmail({draft, fields, sendId, assertDocument}: {
  draft: Draft; fields: SnapshotFields; sendId: string; assertDocument: () => void;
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
    const controller = new AbortController();
    setPreview({status: 'loading'});
    request('/api/v1/draft/email/preview', isEnvelope, controller.signal, {draft: content})
      .then(envelope => { if (!controller.signal.aborted) setPreview({status: 'ready', envelope}); })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setPreview({status: 'error', message: error instanceof ApiError && error.status === 422 ? error.message : 'Email is unavailable right now. Try again.'});
      });
    return () => controller.abort();
  }, [request, content, attempt]);

  const send = useCallback(async (to: string, message: string) => {
    if (sending.current) return;
    sending.current = true;
    setDelivery({status: 'sending'});
    try {
      assertCurrent();
      assertDocument();
      // Never cancelled: the service may already be sending when the page changes.
      const receipt = await request('/api/v1/draft/email', isReceipt, new AbortController().signal, {draft: content, to, message, send_id: sendId});
      setDelivery({status: 'accepted', to: receipt.to});
    } catch (error) {
      setDelivery({status: 'error', message: failure(error)});
    } finally {
      sending.current = false;
    }
  }, [request, assertCurrent, assertDocument, content, sendId]);

  return {preview, delivery, send, retryPreview: () => setAttempt(n => n + 1)};
}
