import {memo, type Ref} from 'react';
import {EdgeBlur} from '../components/ui/EdgeBlur';
import {Glide} from '../components/ui/Glide';
import {BackButton, PassedTitle} from '../components/ui/PageBar';
import {BellSoft, SearchSoft, SettingsSoft} from '../components/ui/SoftIcons';
import {AccountFace, Welcome} from './Greeter';

export interface Identity {
  title: string;
  subtitle: string;
  /** What to call the person or the business in the greeting. Empty when Vayad doesn't know a name. */
  name: string;
  brand: boolean;
  synced: boolean;
}

/** The bar of a main page: the account with a greeting, the page's title once it has scrolled away, and the three global tools. */
export const Header = memo(function Header({title, subtitle, name, brand, synced, news, today, opens, onAccount, onSearch, onNotifications, onSettings, measure}: Identity & {
  onAccount: () => void;
  /** Pages scroll beneath the header, so the app reserves its live height. */
  measure: Ref<HTMLElement>;
  /** Notifications that this account hasn't seen on this device. */
  news: number;
  /** What matters today, in a few words. Empty while Vayad doesn't know. */
  today: string;
  /** The title of what the account button opens. */
  opens: string;
  onSearch: () => void; onNotifications: () => void; onSettings: () => void;
}) {
  return <header className="app-header" ref={measure}>
    <EdgeBlur/>
    <button type="button" className="profile" onClick={onAccount} aria-haspopup="dialog">
      <AccountFace brand={brand} synced={synced}/>
      <Welcome name={name} subtitle={subtitle} today={today}/>
      <span className="visually-hidden">{[title, subtitle].filter(part => part !== name).join(', ')}. {opens}</span>
    </button>
    <PassedTitle/>
    <div className="header-actions">
      <button type="button" className="icon-button header-search" aria-label="Search" aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog" onClick={onSearch}><SearchSoft/></button>
      <button type="button" className="icon-button header-bell" aria-label={news > 0 ? `Notifications, ${news} new` : 'Notifications'}
        data-news={news > 0} onClick={onNotifications}><BellSoft/></button>
      <button type="button" className="icon-button header-settings" aria-label="Settings" onClick={onSettings}><SettingsSoft size={23}/></button>
      <Glide to="pointed"/>
    </div>
  </header>;
});

/** The bar of a page inside a main page. The app draws it, so Back is there while the page loads or fails too. */
export const InnerHeader = memo(function InnerHeader({label, onBack, slot, measure}: {
  label: `Back${string}`; onBack: () => void;
  /** Receives the page's one action (BarAction). */
  slot: Ref<HTMLDivElement>;
  measure: Ref<HTMLElement>;
}) {
  return <header className="app-header inner" ref={measure}>
    <EdgeBlur/>
    <BackButton label={label} onClick={onBack}/>
    <PassedTitle/>
    <div className="bar-action" ref={slot}/>
  </header>;
});
