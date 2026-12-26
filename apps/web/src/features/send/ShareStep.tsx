import {useEffect, useState} from 'react';
import {FileText, Share2} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {deliver, type useShareAccess} from '../share/shareAccess';

export interface PdfSource {name: string; make: (signal: AbortSignal) => Promise<File>; failure: (error: unknown) => string}
type State = {at: 'making'} | {at: 'ready'; file: File} | {at: 'failed'; message: string};
const LONGEST_MS = 15_000;

/** The PDF is made as soon as this step opens: a phone shows its share window only in answer to a tap. */
export function ShareStep({source, title, share, checking, message, onOpened, copy}: {
  source: PdfSource; title: string; share: ReturnType<typeof useShareAccess>['share']; checking: boolean; message: string;
  onOpened: () => void; copy: ((approved: Promise<void>) => Promise<void>) | undefined;
}) {
  const [state, setState] = useState<State>({at: 'making'});
  const [attempt, setAttempt] = useState(0);
  const [first] = useState(source);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LONGEST_MS)]);
    setState({at: 'making'});
    first.make(signal).then(file => { if (!controller.signal.aborted) setState({at: 'ready', file}); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({at: 'failed', message: first.failure(error)}); });
    return () => controller.abort();
  }, [first, attempt]);

  const open = (file: File) => share(async approved => {
    await approved;
    let passed = false;
    // The file goes alone: with a text next to it, some apps take only the text.
    await deliver(async () => { await navigator.share({title, files: [file]}); passed = true; }, 'The share window isn’t available. Try another way.');
    if (passed) onOpened();
  });
  return <>
    <div className="send-file"><span className="row-icon"><Icon as={FileText} size={20}/></span><span className="row-main"><strong dir="auto">{source.name}</strong>
      <small role="status">{state.at === 'making' ? 'Making the PDF…' : state.at === 'ready' ? 'Ready to share' : 'No PDF yet'}</small></span></div>
    {state.at === 'failed' ? <><p role="alert" className="inline-error">{state.message}</p>
        <button type="button" className="button secondary block" onClick={() => setAttempt(n => n + 1)}>Try again</button></>
      : <button type="button" className="button primary block" data-autofocus disabled={state.at !== 'ready'} aria-disabled={checking} onClick={() => { if (state.at === 'ready') void open(state.file); }}>
        <Icon as={Share2} size={18}/>Choose an app</button>}
    <p role="status" className="field-hint">{message}</p>
    <p className="fine-print">This shares the PDF only. Copy the message as well if you want to paste it next to it.</p>
    {copy && <button type="button" className="link-button send-copy" onClick={() => void share(copy, 'The message is copied.')}>Copy the message</button>}
  </>;
}
