import type { SVGProps } from 'react';

type AriesBotIconProps = Omit<SVGProps<SVGSVGElement>,
  'viewBox' | 'children' | 'aria-hidden' | 'role' | 'focusable'>;

/** Decorative, theme-aware Aries assistant icon. Label its parent button. */
export function AriesBotIcon({
  width = 28,
  height = 28,
  ...props
}: AriesBotIconProps) {
  return (
    <svg
      {...props}
      width={width}
      height={height}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {/* Symmetric curling ram horns */}
      <path d="M8 22.8C1.3 21.3 2 13.5 7 10.2C12 6.7 18.4 9.5 20.2 15.8M10.4 22.8C14.2 21.5 13.7 16.6 10.7 16.3C9.9 16.2 9.1 16.5 8.6 17" />
      <path d="M40 22.8C46.7 21.3 46 13.5 41 10.2C36 6.7 29.6 9.5 27.8 15.8M37.6 22.8C33.8 21.5 34.3 16.6 37.3 16.3C38.1 16.2 38.9 16.5 39.4 17" />
      {/* Helmet and forehead panel */}
      <path d="M11.6 32V28C11.6 21.1 16.2 15.6 24 15.6C31.8 15.6 36.4 21.1 36.4 28V31.5C36.4 35.7 33.6 37.6 28.8 37.6" />
      <path d="M20.1 15.9L18.9 18L21 21.9H27L29.1 18L27.9 15.9" />
      {/* Headset earpieces */}
      <path d="M11.8 24.4H10.1C9 24.4 8.5 25.3 8.5 26.4V30.1C8.5 31.3 9.2 32 10.5 32H11.6M36.2 24.4H37.9C39 24.4 39.5 25.3 39.5 26.4V30.1C39.5 31.3 38.8 32 37.5 32H36.4" />
      {/* Visor with a friendly expression */}
      <path d="M20 36.7H18.2C15.5 36.7 13.7 34.3 13.7 31.3V28C13.7 25.6 15.6 23.8 18.1 23.8H29.9C32.4 23.8 34.3 25.6 34.3 28V31.3C34.3 34 32.8 35.7 30.6 36.3" />
      <path d="M17.8 29.9a1.85 1.85 0 0 1 3.7 0M26.5 29.9a1.85 1.85 0 0 1 3.7 0" strokeWidth={1.45} />
      {/* Microphone boom */}
      <rect x="23.6" y="36.2" width="5.2" height="2.8" rx="1.4" />
    </svg>
  );
}

/** Adapter so the Aries glyph can be used wherever a Lucide icon component is expected. */
export function AriesGlyph({size = 24, className}: {size?: number | string | undefined; className?: string | undefined}) {
  return <AriesBotIcon width={size} height={size} className={className}/>;
}
