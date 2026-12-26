import {useCallback, useEffect, useRef, useState} from 'react';
import {useDeviceRecords} from '../../lib/deviceRecords';
import type {Draft} from '../../lib/draft';
import {assertPersonalSession} from '../../lib/personalRecords';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {androidPDF, browserDownload, makePdf, pdfFailure, saveOnAndroid, sharesFiles} from './draftPdf';

const LONGEST_MS = 15_000;
export interface PdfPage {draft: Draft; fields: SnapshotFields}

/** `saved` is said only when the app wrote the file itself. A browser reports no more than that the download began. */
export type PdfState = {at: 'idle'} | {at: 'making'} | {at: 'failed'; message: string}
  | {at: 'ready'; file: File; canShare: boolean; busy: boolean; saved: 'saved' | 'started' | null; message: string};

/**
 * Makes the PDF of the invoice on screen and hands it over. Where nothing can be chosen it is saved right away;
 * a phone that can share files waits, because sharing has to start with a tap.
 */
export function useDraftPdf({owner, draft, fields, mayShare}: {owner: string | null; draft: Draft; fields: SnapshotFields; mayShare: boolean}) {
  const {assertCurrent} = useDeviceRecords();
  const [state, setState] = useState<PdfState>({at: 'idle'});
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), [owner]);

  const verifier = useCallback((signal: AbortSignal) => async () => {
    if (!owner) throw new Error('No account');
    const token = await assertPersonalSession(owner, signal);
    assertCurrent();
    return token;
  }, [owner, assertCurrent]);

  async function save(file: File) {
    if (operation.current) return;
    const controller = new AbortController();
    const {signal} = controller;
    const show = (busy: boolean, saved: 'saved' | 'started' | null, message = '') => {
      if (!signal.aborted) setState({at: 'ready', file, canShare: mayShare && sharesFiles(file), busy, saved, message});
    };
    operation.current = controller;
    show(true, null);
    try {
      const bridge = androidPDF();
      if (bridge) show(false, await saveOnAndroid(bridge, file, signal, verifier(signal)) ? 'saved' : null);
      else {
        await verifier(signal)();
        browserDownload(file);
        show(false, 'started');
      }
    } catch (error) {
      show(false, null, pdfFailure(error));
    } finally {
      if (operation.current === controller) operation.current = null;
    }
  }

  /** Makes the PDF of what is on screen, or of `page` when saving it just gave it a number. */
  async function make(page: PdfPage = {draft, fields}) {
    if (operation.current) return;
    const controller = new AbortController();
    const {signal} = controller;
    let late = false;
    const timer = window.setTimeout(() => { late = true; controller.abort(); }, LONGEST_MS);
    operation.current = controller;
    setState({at: 'making'});
    let file: File | null = null;
    try {
      file = await makePdf(page.draft, page.fields, signal, verifier(signal));
    } catch (error) {
      if (late) setState({at: 'failed', message: 'This took too long. Check your connection and try again.'});
      else if (!signal.aborted) setState({at: 'failed', message: pdfFailure(error)});
    } finally {
      window.clearTimeout(timer);
      if (operation.current === controller) operation.current = null;
    }
    if (!file || signal.aborted) return;
    if (mayShare && sharesFiles(file)) setState({at: 'ready', file, canShare: true, busy: false, saved: null, message: ''});
    else await save(file);
  }

  function cancel() {
    operation.current?.abort();
    operation.current = null;
    setState({at: 'idle'});
  }
  return {state, make, save, cancel};
}
