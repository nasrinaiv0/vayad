import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {kinds, platforms, type Release} from './consoleData';
import type {Save} from './useConsole';

type Controls = {busy:boolean; save:Save};

export function ConsoleReleases({releases,busy,save}: Controls & {releases:Release[]}) {
  const [platform,choose]=useState<Release['platform']>('web');
  const row=releases.find(item=>item.platform===platform);
  if (!releases.length) return <p>Release controls need the latest database migration.</p>;
  return <section className="panel-stack">
    <p>Post one notice on the signed-in home screen of each platform. A new notice replaces the previous one.</p>
    <div className="release-platforms" role="group" aria-label="Platform">
      {(Object.keys(platforms) as Release['platform'][]).map(key=>
        <button type="button" key={key} className={'button '+(key===platform?'primary':'secondary')}
          disabled={busy} aria-pressed={key===platform} onClick={()=>choose(key)}>{platforms[key]}</button>)}
    </div>
    {row ? <ReleaseForm key={row.platform+row.revision} row={row} busy={busy} save={save}/> : <p>This platform is unavailable.</p>}
  </section>;
}

function ReleaseForm({row,busy,save}: Controls & {row:Release}) {
  const [message,setMessage]=useState(row.message);
  const [kind,setKind]=useState<Release['kind']>(row.kind==='off'?'info':row.kind);
  const [version,setVersion]=useState(row.version??'');
  const [preview,setPreview]=useState<Release|null>(null);
  const platform=platforms[row.platform];
  const withdraw=preview?.kind==='off';
  async function confirm() {
    if (!preview || busy) return;
    if (await save({type:'publish',notice:preview},platform+(withdraw?' notice withdrawn.':' notice published.'))) setPreview(null);
  }
  return <>
    <div className="panel-card panel-stack release-preview">
      <h2>{platform} · {row.kind==='off'?'No notice':kinds[row.kind]}</h2>
      {row.kind!=='off' && <>
        <p>{row.message}</p>
        <small>{row.version?'Version '+row.version:'All versions'} · Revision {row.revision}</small>
        <button type="button" className="button secondary" disabled={busy}
          onClick={()=>setPreview({...row,kind:'off',message:'',version:null})}>Withdraw notice</button>
      </>}
    </div>
    <form className="panel-stack" onSubmit={event=>{
      event.preventDefault();
      if (message.trim()) setPreview({...row,kind,message:message.trim(),version:version.trim()||null});
    }}>
      <label className="field">Notice type<select value={kind} onChange={event=>setKind(event.target.value as Release['kind'])}>
        <option value="info">Announcement</option><option value="maintenance">Maintenance</option><option value="update">Update</option>
      </select></label>
      <label className="field">Version<input value={version} onChange={event=>setVersion(event.target.value)}
        pattern="[0-9]{1,5}([.][0-9]{1,5}){1,2}" title="Enter a version like 1.0.3 or leave blank for all versions." placeholder="All versions"/></label>
      <label className="field">Message<input required value={message} maxLength={240} onChange={event=>setMessage(event.target.value)} placeholder="What users need to know"/></label>
      <small>{message.length}/240 · Plain text only. A notice leaves app access and billing unchanged.</small>
      <button className="button primary" disabled={busy||!message.trim()}>Review notice</button>
    </form>
    <Dialog open={!!preview} title={withdraw?'Remove this notice?':'Check your notice'} onClose={()=>setPreview(null)} busy={busy} size="sm">
      <div className="panel-stack release-preview">
        <strong>{platform} · {preview?.version||'All versions'}</strong>
        <p>{withdraw?row.message:preview?.message}</p>
        <button className={'button '+(withdraw?'danger':'primary')} disabled={busy} onClick={()=>void confirm()}>
          {withdraw?'Withdraw notice':'Publish notice'}</button>
      </div>
    </Dialog>
  </>;
}
