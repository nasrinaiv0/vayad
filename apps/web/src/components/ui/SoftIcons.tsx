import {useId} from 'react';

/* Soft, filled navigation icons: rounded geometry only, no sharp corners.
   Each icon is drawn on a 24px grid and inherits `currentColor`. */

interface SoftIconProps { size?: number }

const svg = (size: number) => ({width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: false} as const);

/** Home: rounded roof and a soft door notch. */
export function HomeSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <path className="home-roof" fill="currentColor" d="M10.55 3.27a2.3 2.3 0 0 1 2.9 0l6.62 5.36c.6.49.93 1.22.93 1.99v7.63A2.75 2.75 0 0 1 18.25 21h-2.6c-.75 0-1.35-.6-1.35-1.35v-3.4a2.3 2.3 0 0 0-4.6 0v3.4c0 .75-.6 1.35-1.35 1.35h-2.6A2.75 2.75 0 0 1 3 18.25v-7.63c0-.77.34-1.5.93-1.99l6.62-5.36Z"/>
  </svg>;
}

/** Invoices: two overlapping rounded cards; the gap is a true cut-out (mask), so it works on any background. */
export function CardsSoft({size = 24}: SoftIconProps) {
  const id = useId();
  return <svg {...svg(size)} className="soft-icon">
    <defs>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="#fff"/>
        <rect x="2.7" y="5.4" width="12.6" height="16.4" rx="3.2" fill="#000" stroke="#000" strokeWidth="3.4" strokeLinejoin="round" transform="rotate(-6 9 13.6)"/>
      </mask>
    </defs>
    <g className="invoice-back" mask={`url(#${id})`}>
      <rect x="8.9" y="2" width="12.2" height="16" rx="3.1" fill="currentColor" opacity=".62" transform="rotate(10 15 10)"/>
    </g>
    <g className="invoice-front"><rect x="2.7" y="5.4" width="12.6" height="16.4" rx="3.2" fill="currentColor" transform="rotate(-6 9 13.6)"/></g>
  </svg>;
}

/** Templates: a stack of layouts with two soft tabs above. */
export function StackSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <rect className="template-top" x="7.6" y="2.6" width="8.8" height="2" rx="1" fill="currentColor" opacity=".7"/>
    <rect className="template-middle" x="5.6" y="6" width="12.8" height="2.2" rx="1.1" fill="currentColor" opacity=".85"/>
    <path className="template-face" fill="currentColor" d="M6.4 9.6h11.2c1.6 0 2.9 1.3 2.9 2.9v5.1A3.4 3.4 0 0 1 17.1 21H6.9a3.4 3.4 0 0 1-3.4-3.4v-5.1c0-1.6 1.3-2.9 2.9-2.9Z"/>
  </svg>;
}

/** Clients: the same two-people glyph as before, drawn filled with rounded shoulders. */
export function PeopleSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <g className="client-back">
      <circle cx="16.6" cy="7.6" r="3" fill="currentColor" opacity=".55"/>
      <path fill="currentColor" opacity=".55" d="M15.2 12.9c.45-.07.9-.1 1.4-.1 2.85 0 5.2 1.75 5.2 4.2v.55c0 .8-.65 1.45-1.45 1.45h-2.9c.02-.2.03-.4.03-.6v-.35c0-1.95-.88-3.75-2.28-5.15Z"/>
    </g>
    <g className="client-front">
      <circle cx="9.2" cy="7.3" r="3.7" fill="currentColor"/>
      <path fill="currentColor" d="M9.2 13c3.9 0 6.9 2.3 6.9 5.4v.4c0 1.2-.97 2.2-2.2 2.2H4.5a2.2 2.2 0 0 1-2.2-2.2v-.4c0-3.1 3-5.4 6.9-5.4Z"/>
    </g>
  </svg>;
}

/** Plus with rounded caps for the composer's quick-create button. */
export function PlusSoft({size = 22}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" fill="none"/></svg>;
}

/** Microphone with soft capsule body. */
export function MicSoft({size = 22}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <rect x="9" y="3" width="6" height="11.5" rx="3" stroke="currentColor" strokeWidth="1.8" fill="none"/>
    <path d="M5.8 11.2a6.2 6.2 0 0 0 12.4 0M12 17.6V21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none"/>
  </svg>;
}

/** Send arrow with rounded joins. */
export function SendSoft({size = 20}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon"><path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none"/></svg>;
}

export function FlowSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <path d="M6 8v8h12V8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round"/>
    <path className="flow-pulse" d="M6 8v8h12V8" fill="none" stroke="var(--dock-thumb)" strokeWidth="1.75" strokeLinecap="round" pathLength="100" strokeDasharray="15 100" opacity="0"/>
    <rect className="flow-source" x="2" y="3" width="8" height="8" rx="2.7" fill="currentColor"/>
    <rect className="flow-target" x="14" y="3" width="8" height="8" rx="2.7" fill="currentColor"/>
    <rect className="flow-relay" x="8" y="12" width="8" height="9" rx="2.7" fill="currentColor"/>
  </svg>;
}

/* Search and Notifications are open line drawings beside the solid gear, after the owner's reference. */
const LINE = {fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round'} as const;

/** Search: an open lens with a short handle. */
export function SearchSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <circle className="search-lens" cx="10.7" cy="10.7" r="7.1" {...LINE}/>
    <path d="m15.9 15.9 4.3 4.3" {...LINE}/>
  </svg>;
}

/** Notifications: a rounded bell with a flared rim and a separate clapper. */
export function BellSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <path className="bell-body" d="M12 3.9C8.55 3.9 6.3 6.45 6.3 9.75c0 2.35-.6 3.45-1.5 4.75-.78 1.12-.3 2.05 1 2.18 4.1.42 8.3.42 12.4 0 1.3-.13 1.78-1.06 1-2.18-.9-1.3-1.5-2.4-1.5-4.75C17.7 6.45 15.45 3.9 12 3.9Z" {...LINE}/>
    <path className="bell-clapper" d="M10.15 19.4c.45.75 1.05 1.1 1.85 1.1s1.4-.35 1.85-1.1" {...LINE}/>
  </svg>;
}

/** Settings: a filled gear with six wide, tapered teeth and a round hub, after the owner's reference. */
export function SettingsSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <path className="settings-cog" fill="currentColor" fillRule="evenodd" d="M9.38 5.2L9.67 3.06Q9.83 1.9 11 1.9L13 1.9Q14.17 1.9 14.33 3.06L14.62 5.2A7.28 7.28 0 0 1 16.57 6.33L18.58 5.52Q19.66 5.07 20.25 6.08L21.25 7.82Q21.83 8.83 20.91 9.54L19.2 10.87A7.28 7.28 0 0 1 19.2 13.13L20.91 14.46Q21.83 15.17 21.25 16.18L20.25 17.92Q19.66 18.93 18.58 18.48L16.57 17.67A7.28 7.28 0 0 1 14.62 18.8L14.33 20.94Q14.17 22.1 13 22.1L11 22.1Q9.83 22.1 9.67 20.94L9.38 18.8A7.28 7.28 0 0 1 7.43 17.67L5.42 18.48Q4.34 18.93 3.75 17.92L2.75 16.18Q2.17 15.17 3.09 14.46L4.8 13.13A7.28 7.28 0 0 1 4.8 10.87L3.09 9.54Q2.17 8.83 2.75 7.82L3.75 6.08Q4.34 5.07 5.42 5.52L7.43 6.33A7.28 7.28 0 0 1 9.38 5.2ZM12 8.07a3.93 3.93 0 1 0 0 7.86a3.93 3.93 0 0 0 0-7.86Z"/>
  </svg>;
}

/** Pause: two solid, rounded bars. */
export function PauseSoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <rect x="5.2" y="4" width="5" height="16" rx="1.9" fill="currentColor"/>
    <rect x="13.8" y="4" width="5" height="16" rx="1.9" fill="currentColor"/>
  </svg>;
}

/** Play: a solid triangle with rounded corners, set a little to the right so it looks centred in a round button. */
export function PlaySoft({size = 24}: SoftIconProps) {
  return <svg {...svg(size)} className="soft-icon">
    <path fill="currentColor" d="M6.9 5.75c0-1.55 1.68-2.52 3.02-1.74l10.7 6.25a2.02 2.02 0 0 1 0 3.48l-10.7 6.25a2.01 2.01 0 0 1-3.02-1.74V5.75Z"/>
  </svg>;
}
