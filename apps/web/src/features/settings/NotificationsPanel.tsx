import {useSubscription} from '../../lib/entitlement';
import {Bell, BellRing, CalendarClock, Clock, Mail, Workflow} from 'lucide-react';
import {usePreferences} from '../../lib/preferences';
import {useWorkspaceData} from '../../lib/workspace';
import {Block, Info, ToggleRow, UnavailableRow} from './SettingsParts';

/** Only alerts Vayad really shows are switchable. Channels that need infrastructure say so. */
export function NotificationsPanel({demoActive, onOpenAutomation}: {demoActive:boolean; onOpenAutomation: () => void}) {
  const [prefs, setPref] = usePreferences();
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  const inApp = prefs.inAppAlerts;
  const waiting = 'Turn on in-app notifications first.';
  return <div className="panel-stack">
    {paid && <Block anchor="in-app" title="In-app" scope="device">
      <ul className="card grouped">
        <ToggleRow icon={Bell} title="In-app notifications" sub={demoActive ? 'Show them behind the bell and on Home.' : 'Show them behind the bell.'}
          checked={inApp} onChange={v => setPref('inAppAlerts', v)}/>
        <ToggleRow icon={Clock} title="Overdue" sub={inApp ? 'Payments that are past their due date.' : waiting}
          checked={inApp && prefs.overdueAlerts} disabled={!inApp} onChange={v => setPref('overdueAlerts', v)}/>
        <ToggleRow icon={CalendarClock} title="Due soon" sub={inApp ? 'Payments due today or within 3 days.' : waiting}
          checked={inApp && prefs.paymentReminders} disabled={!inApp} onChange={v => setPref('paymentReminders', v)}/>
      </ul>
    </Block>}
    <Block anchor="channels" title="Channels">
      <ul className="card grouped">
        <UnavailableRow icon={BellRing} title="Push notifications" sub="Push alerts are unavailable."/>
        <UnavailableRow icon={Mail} title="Email notifications" sub="Requires a connected email provider and live sending."/>
      </ul>
      {capabilities?.follow_ups_configured !== true && <p className="fine-print">Alerts about client replies and received payments aren’t available yet.</p>}
    </Block>
    {paid && <Block anchor="automation-alerts" title="Automation">
      <Info rows={[['Activity', 'Reminder timing, rules and history live in Automation'], ['Sending', 'Preview and dry run only']]}/>
      <div><button type="button" className="button secondary" onClick={onOpenAutomation}><Workflow size={16} aria-hidden="true"/> Open Automation</button></div>
    </Block>}
  </div>;
}
