import {followChoice, followPointer} from '../../lib/glide';
import './glide.css';

/**
 * One soft pill for a group of buttons, placed last inside it (owner direction, 24 December). It slides to the
 * button being pointed at, or to the one that was just chosen. The group sets the colour as `--glide`.
 */
export function Glide({to}: {to: 'pointed' | 'chosen'}) {
  return <span className="glide" data-to={to} aria-hidden="true" ref={to === 'chosen' ? followChoice : followPointer}/>;
}
