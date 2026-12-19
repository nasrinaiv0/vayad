import type {ComponentType, ReactElement} from 'react';
import {
  Archive, ArchiveRestore, CalendarClock, ClipboardPaste, Clock, Crown, Download, FileSpreadsheet, FileText, FolderOpen,
  GitBranch, History, Layers, LayoutGrid, Lock, LockKeyhole, LogOut, Mail, Palette, Pencil, Plus, Printer,
  Search, Send, Settings, Share2, Shield, ShieldCheck, Smartphone, Sparkles, Trash, User, UserPlus,
  UserRound, Users, Wallet, Workflow,
} from 'lucide-react';
import type {LucideProps} from 'lucide-react';

export type IconType = ComponentType<LucideProps>;

// Reuse the same artwork at every size. The outline carries the whole silhouette
// so the tint can disappear in high contrast without hiding the action.
const tint = {fill: 'currentColor', fillOpacity: .12};
const person = <>
  <circle {...tint} cx="12" cy="7" r="4.2"/>
  <path {...tint} d="M4 19c0-3.3 3.6-5.4 8-5.4s8 2.1 8 5.4q0 2-3 2H7q-3 0-3-2Z"/>
</>;
const shield = <path {...tint} d="M3.7 8q0-2.4 2.3-3.3l4.3-1.8q1.7-.7 3.4 0L18 4.7q2.3.9 2.3 3.3v2.4q0 6.8-7 10.7-1.3.7-2.6 0-7-3.9-7-10.7Z"/>;
const lock = <>
  <path d="M7.2 10V7.3a4.8 4.8 0 0 1 9.6 0V10"/>
  <rect {...tint} x="3.7" y="9.8" width="16.6" height="11.8" rx="4.1"/>
  <path d="M12 14.5v2.4" strokeWidth="2.4"/>
</>;
const box = <>
  <rect {...tint} x="2.3" y="3" width="19.4" height="5" rx="2"/>
  <path {...tint} d="M4 8v9q0 4 4 4h8q4 0 4-4V8Z"/>
</>;
const artwork = new Map<IconType, ReactElement>([
  [UserRound, person], [User, person],
  [Shield, shield], [ShieldCheck, <>{shield}<path d="m8.5 11.8 2.4 2.4 4.8-5"/></>],
  [LockKeyhole, lock], [Lock, lock],
  [Archive, <>{box}<path d="M9.4 12h5.2"/></>],
  [ArchiveRestore, <>{box}<path d="m9 14.5 3-3 3 3m-3-3v6"/></>],
  [LogOut, <>
    <path {...tint} d="M12.2 16.8v.6q0 3.8-4 3.8h-1q-4.7 0-4.7-4.7v-9q0-4.7 4.7-4.7h1q4 0 4 3.8v.6"/>
    <path d="M8.8 12H21m-4.4-4.4L21 12l-4.4 4.4" strokeWidth="1.95"/>
  </>],
  [UserPlus, <>
    <circle {...tint} cx="9" cy="7" r="4"/>
    <path {...tint} d="M2.2 18.7c0-3.2 3.1-5.2 6.8-5.2s6.8 2 6.8 5.2q0 2.2-3 2.2H5.2q-3 0-3-2.2Z"/>
    <path d="M18.8 6.7v6.4M15.6 9.9H22" strokeWidth="2"/>
  </>],
  [Crown, <>
    <path {...tint} d="M5.1 16.8 2.4 6.9q-.4-1.7 1.1-.8l4.6 3.1 3-5.4q.9-1.5 1.8 0l3 5.4 4.6-3.1q1.5-.9 1.1.8l-2.7 9.9Z"/>
    <path d="M6.2 20.5h11.6" strokeWidth="2"/>
  </>],
  [Download, <>
    <path d="M12 2.8v12m-4.8-4.6L12 15l4.8-4.8" strokeWidth="2"/>
    <path {...tint} d="M3 15.5v1Q3 21 7.5 21h9q4.5 0 4.5-4.5v-1"/>
  </>],
  [History, <>
    <path {...tint} d="M3.9 8a9.3 9.3 0 1 1 .1 8.4"/>
    <path d="M2.7 3.8V9h5M12 7v5.2l3.4 2.1"/>
  </>],
  [Pencil, <>
    <path {...tint} d="m3 17 13-13q2.7-2.7 5 .4 1.6 2.1-.6 4.3L8 21l-5.7.7Z"/>
    <path d="m14.1 5.9 4.2 4.3M3 17l4.6 4"/>
  </>],
  [Mail, <>
    <rect {...tint} x="2.2" y="4" width="19.6" height="16" rx="4.7"/>
    <path d="m3.1 6.7 6.6 5q2.3 1.8 4.6 0l6.6-5"/>
  </>],
  [Send, <>
    <path {...tint} d="m2.9 9 17.4-6.4q1.7-.6 1.1 1.1L15 21q-.5 1.5-1.5.1l-3.9-6.9-6.9-3.8Q1.4 9.6 2.9 9Z"/>
    <path d="M9.6 14.2 21 3"/>
  </>],
  [FolderOpen, <>
    <path d="M2.6 17V7.2q0-3.8 3.8-3.8H9l2.6 2.7H16q3.5 0 3.5 3.1"/>
    <path {...tint} d="m2.9 17.5 1.6-5.3q.7-2.3 3-2.3h12q3.1 0 2.1 3.1l-1.8 5q-.8 2.5-3.5 2.5H5.8q-3.6 0-2.9-3Z"/>
  </>],
  [GitBranch, <>
    <path d="M6.3 8.6v6.8m2.6 1.1c6.4 0 8.8-2.2 8.8-7.8"/>
    <g {...tint}><circle cx="6.3" cy="5.6" r="3"/><circle cx="17.7" cy="5.6" r="3"/><circle cx="6.3" cy="18.4" r="3"/></g>
  </>],
  [Workflow, <>
    <rect {...tint} x="2.6" y="2.6" width="8.2" height="8.2" rx="2.6"/>
    <rect {...tint} x="13.2" y="13.2" width="8.2" height="8.2" rx="2.6"/>
    <path d="M6.7 11.2v2.6q0 3.5 3.5 3.5h2.6"/>
  </>],
  [ClipboardPaste, <>
    <path {...tint} d="M7.4 4.6H7q-3 0-3 3V18q0 3 3 3h3M16.6 4.6h.4q3 0 3 3v.8"/>
    <rect x="8" y="2.5" width="8" height="4" rx="1.8"/>
    <rect {...tint} x="10" y="10.5" width="11" height="11" rx="3"/>
    <path d="M13.2 14.3h4.6m-4.6 3.3h2.7"/>
  </>],
  [FileSpreadsheet, <>
    <rect {...tint} x="4" y="2.5" width="16" height="19" rx="4.1"/>
    <path d="M4 8.2h16M4 14.6h16M11 8.2v13"/>
  </>],
  [Smartphone, <>
    <rect {...tint} x="5.2" y="2.1" width="13.6" height="19.8" rx="3.8"/>
    <path d="M10.3 5.3h3.4M11 18.5h2"/>
  </>],
  [Palette, <>
    <path {...tint} d="M12 2.7a9.3 9.3 0 1 0 0 18.6c3 0 3.2-2.1 2-3.4-1.3-1.5-.6-3.3 1.4-3.3h2c2.6 0 4-1.8 4-4.2 0-4.4-4.2-7.7-9.4-7.7Z"/>
    <g fill="currentColor" stroke="none"><circle cx="7" cy="12" r="1.4"/><circle cx="10.6" cy="7.7" r="1.4"/><circle cx="16" cy="9" r="1.4"/></g>
  </>],
  [Wallet, <>
    <path {...tint} d="M3 8V7q0-2.1 2.8-2.8l8-1.7q3-.6 3 2.2v2M3 8q0-1.3 2-1.3h12q4 0 4 4v6q0 4-4 4H7q-4 0-4-4Z"/>
    <path d="M21 11.3h-4.1a2.4 2.4 0 0 0 0 4.8H21"/>
  </>],
  [Sparkles, <>
    <path {...tint} d="M10.3 4.4q1.7 7.3 8.1 8.7-6.4 1.4-8.1 8.7-1.5-7.3-8.1-8.7 6.6-1.4 8.1-8.7Z"/>
    <path d="M18.5 2.5v5.6m-2.8-2.8h5.6"/>
  </>],
  [Search, <>
    <circle cx="10.5" cy="10.5" r="7.6" {...tint}/>
    <path d="m16 16 4.9 4.9" strokeWidth="2.4"/>
  </>],
  [Settings, <>
    <path {...tint} d="M10 3.4q2-2.2 4 0 1 1.2 2.8 1.1 3-.2 2.8 2.8-.1 1.7 1 2.7 2.2 2 0 4-1.1 1-1 2.7.2 3-2.8 2.8-1.8-.1-2.8 1.1-2 2.2-4 0-1-1.2-2.8-1.1-3 .2-2.8-2.8.1-1.7-1-2.7-2.2-2 0-4 1.1-1 1-2.7-.2-3 2.8-2.8 1.8.1 2.8-1.1Z"/>
    <circle cx="12" cy="12" r="3.4"/>
  </>],
  [FileText, <>
    <path {...tint} d="M4 7q0-4.5 4.5-4.5h4.4q1.4 0 2.5 1.1l3.5 3.5Q20 8.2 20 9.6V17q0 4.5-4.5 4.5h-7Q4 21.5 4 17Z"/>
    <path d="M13.4 2.8V6q0 3 3 3h3.2M8.3 12h7.4m-7.4 4h4.5"/>
  </>],
  [Plus, <>
    <circle cx="12" cy="12" r="10.5" stroke="none" {...tint}/>
    <path strokeWidth="2.2" d="M12 6.5v11M6.5 12h11"/>
  </>],
  [Users, <>
    <circle {...tint} cx="9" cy="7.3" r="3.8"/>
    <path {...tint} d="M2.4 18.5c0-3.1 2.8-5.1 6.6-5.1s6.6 2 6.6 5.1q0 2-2.8 2H5.2q-2.8 0-2.8-2Z"/>
    <path d="M16.5 4.6a3 3 0 0 1 0 5.9m1.6 3.2q3.6 1.3 3.5 4.6"/>
  </>],
  [CalendarClock, <>
    <path d="M9.6 20H7q-4.5 0-4.5-4.5V9Q2.5 4.5 7 4.5h8q4.5 0 4.5 4.5v.4M7 2.5v4m8-4v4M3 9.5h11"/>
    <circle {...tint} cx="16.5" cy="16.5" r="5.3"/>
    <path d="M16.5 14v2.7l1.8.9"/>
  </>],
  [Clock, <>
    <circle {...tint} cx="12" cy="12" r="9.4"/>
    <path d="M12 6.8v5.4l3.7 2.1"/>
  </>],
  [Share2, <>
    <path d="m8.8 10.5 6.4-3.6m-6.4 6.6 6.4 3.6"/>
    <g {...tint}>
      <circle cx="6" cy="12" r="3.3"/>
      <circle cx="18" cy="5.4" r="3.1"/>
      <circle cx="18" cy="18.6" r="3.1"/>
    </g>
  </>],
  [Printer, <>
    <path d="M6.7 7.6V5.3q0-2.8 2.8-2.8h5q2.8 0 2.8 2.8v2.3"/>
    <path {...tint} d="M6.5 17.8q-4 0-4-4v-2.2q0-4 4-4h11q4 0 4 4v2.2q0 4-4 4v-2q0-2-2-2h-7q-2 0-2 2Z"/>
    <path d="M6.5 17.8v1.7q0 2 2 2h7q2 0 2-2v-1.7M16 10.7h1.5"/>
  </>],
  [Trash, <>
    <path {...tint} d="m5.1 6.4.8 11.2q.3 3.9 4.1 3.9h4q3.8 0 4.1-3.9l.8-11.2Z"/>
    <path d="M3 6.4h18M8.6 6V4.9q0-2.4 2.4-2.4h2q2.4 0 2.4 2.4V6M10 10.5v6.4m4-6.4v6.4"/>
  </>],
  [LayoutGrid, <g {...tint}>
    <rect x="3" y="3" width="7.1" height="7.1" rx="2.5"/>
    <rect x="13.9" y="3" width="7.1" height="7.1" rx="2.5"/>
    <rect x="3" y="13.9" width="7.1" height="7.1" rx="2.5"/>
    <rect x="13.9" y="13.9" width="7.1" height="7.1" rx="2.5"/>
  </g>],
  [Layers, <>
    <path {...tint} d="M3.8 6.4 10 3.2q2-1 4 0l6.2 3.2q2.2 1.1 0 2.2L14 11.8q-2 1-4 0L3.8 8.6q-2.2-1.1 0-2.2Z"/>
    <path d="M3 12.6 10 16q2 1 4 0l7-3.4M3 17l7 3.5q2 1 4 0l7-3.5"/>
  </>],
]);

export function Icon({as: Glyph, size = 20}: {as: IconType; size?: number}) {
  const strokeWidth = size < 18 ? 1.9 : 1.7;
  const art = artwork.get(Glyph);
  if (!art) return <Glyph aria-hidden="true" size={size} strokeWidth={strokeWidth}/>;
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"
    style={{flex: 'none'}} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
    {art}
  </svg>;
}
