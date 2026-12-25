import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {FilePicker} from '../../components/ui/FilePicker';
import {isObject} from '../../lib/api';
import {parseDraft, useDraft, type Draft} from '../../lib/draft';
import type {Route} from '../../lib/router';
import {downloadJson, useExportGuard} from './dataFile';

/** Moves the open draft to another device. This is the only file Vayad can read back. */
export function DraftBackup({onOpen}: {onOpen: (route: Route) => void}) {
  const {draft, replace} = useDraft();
  const guardExport = useExportGuard();
  const [pending, setPending] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');

  async function download() {
    const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = draft;
    try {
      setMessage(await downloadJson('vayad-draft-backup.json', {format: 'vayad-draft', version: 1, draft: portable}, guardExport()));
    } catch {
      setMessage('The draft wasn’t saved. Check that you are signed in, then try again.');
    }
  }

  async function load(file: File): Promise<boolean> {
    try {
      if (file.size > 512 * 1024) throw new Error();
      const backup: unknown = JSON.parse(await file.text());
      const restored = isObject(backup) && backup.format === 'vayad-draft' && backup.version === 1 ? parseDraft(backup.draft) : null;
      if (!restored) throw new Error();
      setMessage('');
      const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = restored;
      setPending(portable);
      return true;
    } catch {
      setMessage('Choose a valid Vayad draft backup under 512 KB.');
      return false;
    }
  }

  return <section className="card panel-card" aria-label="Draft backup">
    <p>Save the open draft as a file, then open it here or on another device. The file can hold client details and amounts.</p>
    <div className="button-row"><button type="button" className="button secondary" onClick={download}>Download draft backup</button></div>
    <FilePicker label="Choose a backup to restore" accept="application/json,.json" hint="A Vayad .json backup under 512 KB" onFile={load}/>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={pending !== null} onClose={() => setPending(null)} title="Restore this draft?" size="sm" description="It replaces the draft that is open on this device.">
      <div className="button-row stretch"><button type="button" className="button secondary" onClick={() => setPending(null)}>Cancel</button>
        <button type="button" className="button primary" onClick={() => {
          if (!pending) return;
          replace(pending);
          setPending(null);
          onOpen({view: 'invoice-editor'});
        }}>Restore draft</button></div>
    </Dialog>
  </section>;
}
