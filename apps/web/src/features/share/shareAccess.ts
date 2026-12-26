import {useLayoutEffect, useRef, useState} from 'react';
import {useToast} from '../../components/ui/Toast';
import {ApiError} from '../../lib/api';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {DraftReplacedError} from '../../lib/draft';
import {useWorkspaceData} from '../../lib/workspace';
import {copyWhenApproved} from './handOver';

/** Browsers let a page open an app or write the clipboard for about five seconds after a tap. */
const CHECK_TIMEOUT_MS = 4000;

/** What the person hears when a check refuses: the content never left the app. */
type Untouched = 'Nothing was shared.' | 'Nothing was printed.';

/** Hands content over once `approved` resolves. It must not release anything before that. */
type Deliver = (approved: Promise<void>) => Promise<void>;

class DeliveryError extends Error {}

/** Marks a failure of the destination itself, as opposed to a refused access check. */
export async function deliver(action: () => void | Promise<void>, message: string): Promise<void> {
  try { await action(); } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    throw new DeliveryError(message);
  }
}

/** Copies for an app that can't take a text. When the check refused, the person hears that and not that copying failed. */
export async function deliverCopy(text: string, approved: Promise<void>, message: string): Promise<void> {
  try { await deliver(() => copyWhenApproved(text, approved), message); } catch (error) {
    await approved;
    throw error;
  }
}

function endedMessage(error: unknown, untouched: Untouched): string | null {
  if (error instanceof DraftReplacedError) return 'This invoice changed in another tab. Reload to use the latest version.';
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return 'Your access changed. ' + untouched;
  return null;
}

/**
 * An open sheet proves nothing about the present: verify the owner, plan and draft at the
 * moment content leaves the app. Closing the sheet or changing the document cancels the check.
 */
export function useShareAccess({open, version, assertDocument, onStale}: {
  open: boolean; version: unknown; assertDocument?: (() => void) | undefined; onStale: () => void;
}) {
  const {confirmSubscription} = useWorkspaceData();
  const {assertCurrent} = useDeviceRecords();
  const toast = useToast();
  const operation = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');

  useLayoutEffect(() => () => operation.current?.abort(), [open, version, assertCurrent]);

  async function share(send: Deliver, done = '', untouched: Untouched = 'Nothing was shared.') {
    if (operation.current) return;
    const controller = new AbortController();
    const {signal} = controller;
    operation.current = controller;
    let timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, CHECK_TIMEOUT_MS);
    const approve = async () => {
      await confirmSubscription(signal);
      // Storage events and React renders can lag behind the response.
      signal.throwIfAborted();
      try { assertCurrent(); } catch { throw new ApiError('Device data has changed.', 401); }
      assertDocument?.();
      window.clearTimeout(timer);
    };
    setChecking(true);
    setMessage('Checking your access…');
    try {
      const approved = approve();
      await Promise.all([approved, send(approved)]);
      setMessage(done);
    } catch (error) {
      const ended = endedMessage(error, untouched);
      if (signal.aborted && !timedOut) setMessage('');
      else if (error instanceof DeliveryError) setMessage(error.message);
      else if (ended) {
        setMessage('');
        onStale();
        toast(ended, 'error');
      } else setMessage('We couldn’t confirm your access. ' + untouched + ' Try again.');
    } finally {
      window.clearTimeout(timer);
      operation.current = null;
      setChecking(false);
    }
  }

  /** Printing hands over the whole document, so it passes the same check. */
  const printWith = (print: () => void) => share(async approved => { await approved; print(); }, '', 'Nothing was printed.');

  return {share, printWith, checking, message, clearMessage: () => setMessage('')};
}
