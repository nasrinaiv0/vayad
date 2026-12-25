import {Bell, BellRing, CalendarClock, Clock, Mail, Workflow} from 'lucide-react';
import {useSubscription} from '../../lib/entitlement';
import {usePreferences} from '../../lib/preferences';
import {useWorkspaceData} from '../../lib/workspace';
import {Block, LinkRow, ScopeNote, ToggleRow, UnavailableRow} from './SettingsParts';

/** Only alerts Vayad really shows are switchable. The others say they are not ready. */
export function NotificationsPanel({demoActive, onOpenAutomation}: {demoActive: boolean; onOpenAutomation: () => void}) {
  const [prefs, setPref] = usePreferences();
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  const inApp = prefs.inAppAlerts;
  const waiting = 'Turn on in-app notifications first.';
  return <div className="panel-stack">
    {paid && <>
      <ScopeNote scope="device"/>
      <Block anchor="in-app" title="Inside Vayad">
        <ul className="card grouped">
          <ToggleRow icon={Bell} title="In-app notifications" sub={demoActive ? 'Show them behind the bell and on Home.' : 'Show them behind the bell.'}
            checked={inApp} onChange={v => setPref('inAppAlerts', v)}/>
          <ToggleRow icon={Clock} title="Overdue" sub={inApp ? 'Payments that are past their due date.' : waiting}
            checked={inApp && prefs.overdueAlerts} disabled={!inApp} onChange={v => setPref('overdueAlerts', v)}/>
          <ToggleRow icon={CalendarClock} title="Due soon" sub={inApp ? 'Payments due today or within 3 days.' : waiting}
            checked={inApp && prefs.paymentReminders} disabled={!inApp} onChange={v => setPref('paymentReminders', v)}/>
        </ul>
        {capabilities?.follow_ups_configured !== true && <p className="fine-print">Alerts about client replies and received payments aren’t available yet.</p>}
      </Block>
    </>}
    <Block anchor="channels" title="Outside Vayad">
      <ul className="card grouped">
        <UnavailableRow icon={BellRing} title="Push notifications" sub="Alerts on your lock screen"/>
        <UnavailableRow icon={Mail} title="Email notifications" sub="Alerts in your inbox"/>
      </ul>
      <p className="fine-print">{paid ? 'Vayad alerts you inside the app. Email and push alerts aren’t available yet.' : 'Email and push alerts aren’t available yet.'}</p>
    </Block>
    {paid && <Block anchor="automation-alerts" title="Reminders to clients">
      <ul className="card grouped"><LinkRow icon={Workflow} title="Open Automation" sub="When to remind, on what conditions, and the history" onClick={onOpenAutomation}/></ul>
    </Block>}
  </div>;
}
