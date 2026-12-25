import {memo, type CSSProperties, type Ref} from 'react';
import {BrandMark} from '../components/ui/BrandMark';
import {EdgeBlur} from '../components/ui/EdgeBlur';
import {Glide} from '../components/ui/Glide';
import {BackButton, PassedTitle} from '../components/ui/PageBar';
import {BellSoft, SearchSoft, SettingsSoft} from '../components/ui/SoftIcons';
import {avatarHue, initials} from '../lib/format';

export interface Identity {
  title: string;
  subtitle: string;
  brand: boolean;
  synced: boolean;
}

/** The bar of a main page: the account, the page's title once it has scrolled away, and the three global tools. */
export const Header = memo(function Header({title, subtitle, brand, synced, news, onAccount, onSearch, onNotifications, onSettings, measure}: Identity & {
  onAccount: () => void;
  /** Pages scroll beneath the header, so the app reserves its live height. */
  measure: Ref<HTMLElement>;
  /** Notifications that this account hasn't seen on this device. */
  news: number;
  onSearch: () => void; onNotifications: () => void; onSettings: () => void;
}) {
  const label = title.includes('@') || title.length > 20 ? 'Vayad' : title;
  return <header className="app-header" ref={measure}>
    <EdgeBlur/>
    <button type="button" className="profile" onClick={onAccount} aria-haspopup="dialog"
      aria-label={`${title}, ${subtitle}. Switch account`}>
      <span className={brand ? 'profile-avatar brand' : 'profile-avatar'} aria-hidden="true" style={{'--hue': avatarHue(title)} as CSSProperties}>
        {brand ? <BrandMark size={34}/> : <span>{initials(title)}</span>}
        {synced && <span className="profile-dot"/>}
      </span>
      <span className="profile-label"><strong>{label}</strong><small>{subtitle}</small></span>
    </button>
    <PassedTitle/>
    <div className="header-actions">
      <button type="button" className="icon-button header-search" aria-label="Search" aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog" onClick={onSearch}><SearchSoft/></button>
      <button type="button" className="icon-button header-bell" aria-label={news > 0 ? `Notifications, ${news} new` : 'Notifications'}
        data-news={news > 0} aria-haspopup="dialog" onClick={onNotifications}><BellSoft/></button>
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
