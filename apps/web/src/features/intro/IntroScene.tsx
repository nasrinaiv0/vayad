import {Fox} from '../../components/ui/Fox';
import './intro.css';

/** The mascot has a dedicated space above the brand, even on short landscape screens. */
export default function IntroScene() {
  return <Fox className="intro-mascot" pose="welcome" size={156}/>;
}
