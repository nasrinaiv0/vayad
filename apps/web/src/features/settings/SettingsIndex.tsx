import {useEffect, useState, type ReactNode} from 'react';
import type {User} from '@supabase/supabase-js';
import {CircleHelp, Gauge} from 'lucide-react';
import {Address} from '../../components/ui/Address';
import {EmptyState, Icon, SearchField} from '../../components/ui/primitives';
import {BackButton, PageBar} from '../../components/ui/PageBar';
import {useSubscription} from '../../lib/entitlement';
import {countries} from '../../lib/markets';
import {usePreferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';
import {backLabel, goBack, type Route} from '../../lib/router';
import {LogoutDialog, useOnlyOnDevice} from '../account/LogoutDialog';
import {consoleEntry} from '../console/consoleData';
import {findSettings, type SettingHit} from './findSettings';
import {PANEL_TITLE} from './settingsCatalog';
import {LinkRow} from './SettingsParts';

const groupId = (title: string) => 'settings-' + title.toLowerCase().replace(/[^a-z]+/g, '-');
const THEME = {system: 'Follows your device', light: 'Light', dark: 'Dark'} as const;

/** What each setting is now, in a few words. Rows without a value keep the line that explains them. */
function useCurrentValues(user: User | null, plan: string): Readonly<Partial<Record<string, ReactNode>>> {
  const [prefs] = usePreferences();
  const {state} = useProfile();
  const profile = state.status === 'ready' ? state.profile : null;
  const country = countries.find(option => option.code === prefs.country)?.name ?? prefs.country;
  const ways = profile?.paymentMethods.length ?? 0;
  return {
    profile: user?.email ? <>{plan} · <Address email={user.email}/></> : plan,
    ...(profile?.name ? {design: profile.name} : {}),
    ...(ways ? {methods: ways === 1 ? '1 way to pay you' : `${ways} ways to pay you`} : {}),
    ...(profile?.policies ? {'terms-policies': 'Printed on new invoices'} : {}),
    'invoice-defaults': `Due in ${prefs.paymentTermsDays} days`,
    appearance: THEME[prefs.theme],
    'language-region': `${country} · ${prefs.homeCurrency}`,
    notifications: prefs.inAppAlerts ? 'On inside Vayad' : 'Off',
  };
}

/** Only an owner signed in with two-factor sees the entry. The console checks again on every request. */
function useOwnsVayad(userId: string | undefined): boolean {
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    consoleEntry(userId, controller.signal)
      .then(open => { if (!controller.signal.aborted) setOwner(open ? userId : null); })
      .catch(() => { if (!controller.signal.aborted) setOwner(null); });
    return () => controller.abort();
  }, [userId]);
  return userId !== undefined && owner === userId;
}

export function SettingsIndex({user, demoActive, onOpen, exitTo}: {
  user: User | null; demoActive: boolean; onOpen: (route: Route) => void; exitTo: Route;
}) {
  const [query, setQuery] = useState('');
  /** What log-out would remove for good, while the question about it is open. */
  const [clears, setClears] = useState<readonly string[] | null>(null);
  const onlyOnDevice = useOnlyOnDevice(user?.id);
  const paid = useSubscription();
  const values = useCurrentValues(user, demoActive ? 'Demo' : paid ? 'Premium' : 'Free');
  const searching = query.trim() !== '';
  const sections = findSettings(query, {paid, signedIn: user !== null, demo: demoActive});
  const showConsole = useOwnsVayad(user?.id) && 'owner console accounts access ai requests'.includes(query.trim().toLowerCase());
  const found = sections.reduce((count, section) => count + section.hits.length, showConsole ? 1 : 0);

  function open({row, block}: SettingHit) {
    const {kind} = row;
    if (kind.type === 'log-out') setClears(onlyOnDevice());
    else if (kind.type === 'link') onOpen({view: kind.to});
    else onOpen({view: 'settings', section: block ?? kind.panel});
  }

  return <section className="settings settings-index" aria-labelledby="settings-title">
    <PageBar><BackButton label={backLabel(exitTo)} onClick={() => goBack(exitTo)}/><h1 id="settings-title">Settings</h1>
      <button type="button" className="icon-button" aria-label="Help" onClick={() => onOpen({view: 'settings', section: 'help'})}><Icon as={CircleHelp} size={20}/></button></PageBar>
    <div className="settings-scroll" tabIndex={0}>
      <div className="settings-header">
        <SearchField label="Search settings" value={query} onChange={setQuery} placeholder="Search settings"/>
      </div>
      <p className="visually-hidden" role="status">{searching && found > 0 ? `${found} ${found === 1 ? 'setting' : 'settings'} found` : ''}</p>
      {found === 0 && <EmptyState level={2} live title={`No settings match “${query}”`}
        action={<button type="button" className="button secondary" onClick={() => setQuery('')}>Clear search</button>}>Try one word, like “logo” or “dark”.</EmptyState>}
      <div className="settings-columns">
        {sections.map(({title, hits}) => <section key={title} className="settings-group" aria-labelledby={groupId(title)}>
          <h2 id={groupId(title)}>{title}</h2>
          <ul className="card grouped">{hits.map(({row, block}) => <LinkRow key={row.id} id={row.id} icon={row.icon} title={row.label}
            sub={block ? PANEL_TITLE[block] : searching ? row.sub : values[row.id] ?? row.sub}
            danger={row.danger ?? false} leads={row.kind.type !== 'log-out'} onClick={() => open({row, ...(block ? {block} : {})})}/>)}</ul>
        </section>)}
        {showConsole && <section className="settings-group" aria-labelledby="settings-owner">
          <h2 id="settings-owner">Owner</h2>
          <ul className="card grouped"><LinkRow icon={Gauge} title="Owner console" sub="Accounts, access and requests" onClick={() => location.assign('/owner')}/></ul>
        </section>}
      </div>
    </div>
    {user && clears && <LogoutDialog owner={user.id} {...(clears.length ? {clears} : {})} onClose={() => setClears(null)} onOpenDraft={() => onOpen({view: 'invoice-editor'})}/>}
  </section>;
}
