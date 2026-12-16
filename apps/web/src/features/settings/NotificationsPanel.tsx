import {useSubscription} from '../../lib/entitlement';
import {Bell, BellRing, Clock, Mail, MessageCircle, Workflow} from 'lucide-react';
import {usePreferences} from '../../lib/preferences';
import {Block, Info, ToggleRow, UnavailableRow} from './SettingsParts';

/** Only alerts Home actually renders are switchable. Channels that need infrastructure say so. */
export function NotificationsPanel({demoActive, onOpenAutomation}: {demoActive:boolean; onOpenAutomation: () => void}) {
  const [prefs, setPref] = usePreferences();
  const paid = useSubscription();
  const inApp = prefs.inAppAlerts;
  return <div className="panel-stack">
    {demoActive && paid && <Block anchor="in-app" title="In-app" scope="device">
      <ul className="card grouped">
        <ToggleRow icon={MessageCircle} title="Follow-ups on Home" sub="Show the Follow-ups card on Home." checked={inApp} onChange={v => setPref('inAppAlerts', v)}/>
        <ToggleRow icon={Clock} title="Overdue invoice alerts" sub={inApp ? 'List overdue invoices in Follow-ups.' : 'Turn on Follow-ups on Home first.'}
          checked={inApp && prefs.overdueAlerts} disabled={!inApp} onChange={v => setPref('overdueAlerts', v)}/>
        <ToggleRow icon={BellRing} title="Upcoming reminders" sub={inApp ? 'List scheduled reminders. No messages are sent.' : 'Turn on Follow-ups on Home first.'}
          checked={inApp && prefs.paymentReminders} disabled={!inApp} onChange={v => setPref('paymentReminders', v)}/>
      </ul>
    </Block>}
    <Block anchor="channels" title="Channels">
      <ul className="card grouped">
        <UnavailableRow icon={Bell} title="Push notifications" sub="Push alerts are unavailable."/>
        <UnavailableRow icon={Mail} title="Email notifications" sub="Requires a connected email provider and live sending."/>
      </ul>
      <p className="fine-print">Payment and client-response notifications need verified provider events, which are not enabled in this build.</p>
    </Block>
    {paid && <Block anchor="automation-alerts" title="Automation">
      <Info rows={[['Activity', 'Reminder timing, rules and history live in Automation'], ['Sending', 'Preview and dry run only']]}/>
      <div><button type="button" className="button secondary" onClick={onOpenAutomation}><Workflow size={16} aria-hidden="true"/> Open Automation</button></div>
    </Block>}
  </div>;
}
