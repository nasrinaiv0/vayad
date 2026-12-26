import {CalendarClock, History} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {BellSoft, CardsSoft, FlowSoft, HomeSoft, PeopleSoft, PlusSoft, SearchSoft, SettingsSoft, StackSoft} from '../../components/ui/SoftIcons';
import {AppMap} from './AppMap';
import {EXAMPLE} from './scenes';

/** Vayad's Automation page around its map, for the moments the camera stands further away. */
export function AppScreen() {
  return <div className="film-app"><div className="app-lens">
    <div className="app-page">
      <span className="app-face"><img src="/fox/face.webp" width="192" height="192" alt="" decoding="async"/></span>
      <p className="app-hello"><small>Good morning</small><b>{EXAMPLE.sender.split(' ')[0]}</b></p>
      <span className="app-tools"><SearchSoft size={24}/><BellSoft size={24}/><SettingsSoft size={23}/></span>
      <p className="app-title">Automation</p>
      <p className="app-links"><Icon as={CalendarClock} size={17}/><span>Recurring</span><Icon as={History} size={17}/><span>History</span></p>
      <p className="app-ask"><span><PlusSoft size={22}/></span>Ask Aries…</p>
      <span className="app-dock"><i/><HomeSoft size={26}/><CardsSoft size={26}/><StackSoft size={26}/><FlowSoft size={26}/><PeopleSoft size={26}/></span>
    </div>
    <AppMap/>
  </div></div>;
}
