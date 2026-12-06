import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import './header.css';

type Theme='system'|'light'|'dark';
const preferenceKey='vayad.appearance';
function readTheme():Theme{
  try {
    const value=localStorage.getItem(preferenceKey);
    if(value==='dark'||value==='light') return value;
  }catch{/* Storage may be unavailable in a private session. */}
  return 'system';
}
export function WorkspaceHeader({account,onSearch}:{account:ReactNode;onSearch:()=>void}){
  const [theme,setTheme]=useState(readTheme);
  const settings=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{document.documentElement.dataset.theme=theme},[theme]);
  function choose(value:Theme){
    setTheme(value);
    try{localStorage.setItem(preferenceKey,value)}catch{/* The preference still applies for this visit. */}
  }
  return <header className="top workspace-header">
    <div className="workspace-profile">{account}</div>
    <div className="brand"><img width="44" height="44" src="/branding/original/stores/google-play-512.png" alt="Vayad app icon"/><div><strong>vayad.</strong><small>Draft workspace</small></div></div>
    <div className="header-tools">
      <button aria-label="Search workspace" onClick={onSearch}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg></button>
      <button aria-label="Settings" onClick={()=>settings.current?.showModal()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h8m4 0h4M4 17h2m4 0h10"/><circle cx="14" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg></button>
    </div>
    <dialog ref={settings} aria-labelledby="workspace-settings-title">
      <div className="section-head"><h2 id="workspace-settings-title">Workspace settings</h2><button className="secondary" onClick={()=>settings.current?.close()}>Close</button></div>
      <label className="theme-setting">Theme<select value={theme} onChange={e=>choose(e.target.value as Theme)}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    </dialog>
  </header>;
}
