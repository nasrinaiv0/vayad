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
      <path d="M8 22 5 6Q13 7 19 14Q24 12 29 14Q35 7 43 6L40 22L44 29Q37 32 30 39Q24 45 18 39Q11 32 4 29Z"/>
      <path d="M6 27Q17 26 24 37Q31 26 42 27M10 13L14 17M38 13L34 17"/>
      <g fill="currentColor"><circle cx="17" cy="24" r="1.6"/><circle cx="31" cy="24" r="1.6"/>
        <path d="M21 34Q24 32 27 34L24 37Z"/></g>
    </svg>
  );
}

/** Adapter so the Aries glyph can be used wherever a Lucide icon component is expected. */
export function AriesGlyph({size = 24, className}: {size?: number | string | undefined; className?: string | undefined}) {
  return <AriesBotIcon width={size} height={size} className={className}/>;
}
