import {PLANE, PLANE_VIEWBOX} from './brandPlane';

/** The paper plane sits directly on the current surface. Only launcher icons use a tile. */
export function BrandMark({size, className = '', label}: {
  size: number; className?: string; label?: string;
}) {
  return <svg className={`brand-mark ${className}`.trim()}
    viewBox={PLANE_VIEWBOX} width={size} height={size}
    role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
    <path d={PLANE} transform="translate(13 10)" fill="#d1b939"/>
    <path d={PLANE} transform="translate(3 1)" fill="currentColor"/>
  </svg>;
}
