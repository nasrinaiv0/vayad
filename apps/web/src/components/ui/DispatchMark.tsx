import './dispatch.css';

/** Decorative feedback. The adjacent status text always supplies the actual outcome.
 * The two wings hinge shut while the folder's tab and front pocket unfold. */
export function DispatchMark({mode}: {mode: 'flight' | 'plane' | 'fold' | 'folder'}) {
  return <span className={'dispatch dispatch-' + mode} aria-hidden="true">
    <svg viewBox={mode === 'folder' || mode === 'fold' ? '-5 -4 118 118' : '2 1 104 104'}
      width="24" height="24" focusable="false">
      <g className="dispatch-art">
      {mode !== 'folder' && <g className="dispatch-plane" fill="currentColor">
        <path className="dispatch-wing" d="M16 38 79 17Q86 15 83 22L65 34 33 54 15 45Q9 41 16 38Z"/>
        <path d="M79 17Q86 15 83 22L60 82Q58 87 54 82L39 60 65 34Z"/>
      </g>}
      {(mode === 'folder' || mode === 'fold') && <g className="dispatch-file">
        <path fill="currentColor" d="M8 29Q8 19 18 19H35Q40 19 45 24L51 30H81Q91 30 91 40V73Q91 82 82 82H18Q8 82 8 72Z"/>
        <path fill="var(--brand-tile)" d="M13 35H86V52H13Z"/>
        <path fill="currentColor" className="dispatch-flap" d="M9 48Q8 41 16 41H86Q94 41 93 49L89 74Q88 82 80 82H21Q13 82 12 74Z"/>
        <path fill="var(--brand-tile)" d="M60 65H77Q81 65 81 68Q81 71 77 71H60Q56 71 56 68Q56 65 60 65Z"/>
      </g>}
      </g>
    </svg>
  </span>;
}
