/** Keep the same wing and optical centre as the launcher in /vayad-dispatch.svg. */
const PLANE = 'M16 38 79 17Q86 15 83 22L60 82Q58 87 54 82L39 60 65 34 33 54 15 45Q9 41 16 38Z';

/** Avatars keep the free-standing plane. The full logo follows the app's selected theme. */
export function BrandMark({size, className = '', label, tile = false}: {
  size: number; className?: string; label?: string; tile?: boolean;
}) {
  return <svg className={`brand-mark ${tile ? 'brand-tile' : ''} ${className}`.trim()}
    viewBox={tile ? '5 2 104 104' : '12 9 90 90'} width={size} height={size}
    role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
    <path d={PLANE} transform="translate(13 10)" fill="#d1b939"/>
    <path d={PLANE} transform="translate(3 1)" fill="currentColor"/>
  </svg>;
}
