import {GroupCollection} from './GroupCollection';

/** The same builder inside Settings, as a preview. Business plans are opened from the Automation page. */
export function AutomationStudio() {
  return <div className="studio"><GroupCollection owner={null}/></div>;
}
