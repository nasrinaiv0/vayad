import {navigate} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {GroupCollection} from './GroupCollection';

/** The same map inside Settings. */
export function AutomationStudio() {
  const {owner} = useWorkspaceData();
  return <div className="studio"><GroupCollection owner={owner} onOpen={navigate}/></div>;
}
