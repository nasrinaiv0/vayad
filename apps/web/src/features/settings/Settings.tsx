import {useEffect} from 'react';
import type {User} from '@supabase/supabase-js';
import {BackButton, PageBar} from '../../components/ui/PageBar';
import {useSubscription} from '../../lib/entitlement';
import {backLabel, goBack, previousView, type Route} from '../../lib/router';
import {PlanRequired} from '../device/DeviceWorkspace';
import './settings.css';
import {isPanel, needsPlan, PANEL_ALIAS, PANEL_PARENT, PANEL_TITLE, type PanelId} from './settingsCatalog';
import {SettingsIndex} from './SettingsIndex';
import {SettingsPanel, type PanelProps} from './SettingsPanel';

const INDEX: Route = {view: 'settings', section: null};

/** Merged pages keep working: an old id opens its page and scrolls to the matching block. */
function find(section: string | null): {asked: PanelId; panel: PanelId; anchor?: string} | null {
  const asked = section === 'lock' || section === 'biometric' ? 'privacy' : section;
  if (!isPanel(asked)) return null;
  return {asked, panel: asked, ...PANEL_ALIAS[asked]};
}

export function Settings({section, exitTo, ...panelProps}: PanelProps & {
  section: string | null;
  /** The main page Settings was opened over, for a direct link without a page to go back to. */
  exitTo: Route;
  user: User | null;
}) {
  const page = find(section), name = page ? PANEL_TITLE[page.panel] : 'Settings';
  // The name in the browser's tab and history, so the pages can be told apart.
  useEffect(() => { document.title = name + ' · Vayad'; }, [name]);
  if (!page) return <SettingsIndex user={panelProps.user} demoActive={panelProps.demoActive} onOpen={panelProps.onOpen} exitTo={exitTo}/>;
  return <SettingsPage {...page} {...panelProps}/>;
}

function SettingsPage({asked, panel, anchor, ...props}: PanelProps & {asked: PanelId; panel: PanelId; anchor?: string}) {
  const paid = useSubscription();
  const parent = PANEL_PARENT[panel];
  const source = previousView();
  const locked = !paid && (needsPlan(asked) || needsPlan(panel));
  useEffect(() => {
    if (!anchor) return;
    const heading = document.getElementById('sec-title-' + anchor);
    heading?.scrollIntoView({block: 'start'});
    heading?.focus({preventScroll: true});
  }, [anchor, panel]);

  return <section className={'settings' + (panel === 'automation' ? ' settings-wide' : '')} aria-labelledby="panel-title">
    <PageBar>
      <BackButton label={parent && (!source || source === 'settings') ? `Back to ${PANEL_TITLE[parent]}` : backLabel(INDEX)}
        onClick={() => goBack({view: 'settings', section: parent ?? null})}/>
      {/* Mailbox pages carry their name in a hero card, like the app's other detail pages. */}
      <h1 id="panel-title" className={panel === 'email-gmail' || panel === 'email-outlook' ? 'visually-hidden' : undefined}>{PANEL_TITLE[panel]}</h1>
    </PageBar>
    <div className="settings-scroll" tabIndex={0}>
      <div className="panel-body">{locked
        ? <PlanRequired title={PANEL_TITLE[asked]} onCompare={() => props.onOpen({view: 'premium'})}/>
        : <SettingsPanel id={panel} {...props}/>}</div>
    </div>
  </section>;
}
