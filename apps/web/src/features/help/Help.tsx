import {BackButton, PageBar} from '../../components/ui/PageBar';
import {backLabel, goBack, type Route} from '../../lib/router';
import '../settings/settings.css';
import {HelpCenter} from './HelpCenter';

const SETTINGS: Route = {view: 'settings', section: null};

export function Help({onOpen}: {onOpen: (route: Route) => void}) {
  return <section className="settings" aria-labelledby="help-title">
    <PageBar>
      <BackButton label={backLabel(SETTINGS)} onClick={() => goBack({view: 'settings', section: 'help-about'})}/>
      <h1 id="help-title">Help Center</h1>
    </PageBar>
    <div className="settings-scroll" tabIndex={0}><div className="panel-body"><HelpCenter onOpen={onOpen}/></div></div>
  </section>;
}
