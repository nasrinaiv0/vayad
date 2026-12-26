/** Aries as a still picture. The browser takes the small file wherever that is sharp enough for the screen. */
export function Fox({pose, size, className, alt = ''}: {pose: 'welcome' | 'working'; size: number; className?: string; alt?: string}) {
  return <img className={className} src={`/fox/${pose}.webp`} srcSet={`/fox/${pose}-360.webp 360w, /fox/${pose}.webp 640w`}
    sizes={`${size}px`} width={size} height={size} alt={alt} decoding="async"/>;
}
