/** The Vayad paper plane, the same path as the app icon in /vayad-dispatch.svg. */
const PLANE = 'M16 38 79 17Q86 15 83 22L60 82Q58 87 54 82L39 60 65 34 33 54 15 45Q9 41 16 38Z';

/**
 * The paper plane alone, without the app icon's tile or any outline (owner direction, 14 December).
 * The front wing takes the surrounding text colour so the mark reads on light and dark surfaces;
 * the back wing keeps the brand gold. App icons and favicons keep their tile.
 */
export function BrandMark({size, className, label}: {size: number; className?: string; label?: string}) {
  return <svg className={className ? 'brand-mark ' + className : 'brand-mark'} viewBox="9 10 93 93" width={size} height={size}
    role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
    <path d={PLANE} transform="translate(13 10)" fill="#d1b939"/>
    <path d={PLANE} transform="translate(3 1)" fill="currentColor"/>
  </svg>;
}
