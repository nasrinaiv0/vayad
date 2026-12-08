import type {CSSProperties} from 'react';

/** Confetti count: enough to feel like a celebration, few enough to stay cheap on older phones. */
const PIECES = 36;
const COLOURS = ['var(--accent)', '#2fa557', '#4c6a92', '#f38b7f', '#94b6f7', 'var(--text)'] as const;

/** Deterministic spread (no Math.random during render): golden-angle directions, varied reach. */
const confetti = Array.from({length: PIECES}, (_, i) => {
  const angle = i * 137.508;
  const reach = 110 + ((i * 53) % 120);
  return {
    x: Math.round(Math.cos(angle * Math.PI / 180) * reach),
    y: Math.round(Math.sin(angle * Math.PI / 180) * reach * 0.8 - 40),
    spin: (i % 2 ? 1 : -1) * (180 + (i * 47) % 360),
    delay: (i % 6) * 22,
    colour: COLOURS[i % COLOURS.length]!,
    shape: i % 3,
  };
});

/** Completion burst behind the hero: a ring pulse, confetti and a check that draws itself. */
export function Celebration() {
  return <div className="celebration" aria-hidden="true">
    <span className="celebration-ring"/>
    {confetti.map((piece, i) => <i key={i} className={'confetti shape-' + piece.shape} style={{
      '--x': piece.x + 'px', '--y': piece.y + 'px', '--spin': piece.spin + 'deg', '--delay': piece.delay + 'ms', '--c': piece.colour,
    } as CSSProperties}/>)}
    <svg className="celebration-check" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" pathLength="1"/><path d="M15 27l7 7 15-16" pathLength="1"/></svg>
  </div>;
}
