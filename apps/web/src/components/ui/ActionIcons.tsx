import type {ComponentType, ReactElement} from 'react';
import {CalendarClock, Clock, FileText, Layers, LayoutGrid, Plus, Printer, Search, Settings, Share2, Trash, Users} from 'lucide-react';
import type {LucideProps} from 'lucide-react';

export type IconType = ComponentType<LucideProps>;

// Reuse the same artwork at every size. The outline carries the whole silhouette
// so the tint can disappear in high contrast without hiding the action.
const tint = {fill: 'currentColor', fillOpacity: .12};
const artwork = new Map<IconType, ReactElement>([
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
