import {useWeather, WeatherSetting} from '../weather/Weather';
import {Monitor, Moon, Sun, Check, RotateCcw} from 'lucide-react';
import {Glide} from '../../components/ui/Glide';
import {Icon, moveRadio, Toggle, type IconType} from '../../components/ui/primitives';
import {formatDate, formatMinor} from '../../lib/format';
import {PREFERENCE_DEFAULTS, usePreferences, type Corners, type Density, type DisplayFont, type TextSize, type Theme, type Preferences} from '../../lib/preferences';
import {Block, Choice, ScopeNote} from './SettingsParts';
import {FilmReplay} from '../film/FilmReplay';
import {PaperSwatch} from './PaperSwatch';

const THEMES: ReadonlyArray<{value: Theme; label: string; icon: IconType}> = [
  {value: 'system', label: 'System', icon: Monitor}, {value: 'light', label: 'Light', icon: Sun}, {value: 'dark', label: 'Dark', icon: Moon},
];
/** Keys this page owns; "Reset appearance" restores exactly these and nothing else. */
const APPEARANCE_KEYS = ['theme', 'glass', 'glassClarity', 'corners', 'font', 'textSize', 'density', 'reduceMotion', 'intro', 'sounds'] as const satisfies ReadonlyArray<keyof Preferences>;

/** Sample row drawn with the live tokens, so every control below is visible as it changes. */
function LivePreview() {
  const [prefs] = usePreferences();
  return <section className="card panel-card appearance-preview" aria-label="Live preview">
    <div className="preview-row">
      <PaperSwatch/>
      <span className="preview-main"><strong>Sample invoice</strong><small>Due {formatDate('2026-12-31')}</small></span>
      <strong className="preview-amount">{formatMinor(prefs.homeCurrency, 125000, {cents: true})}</strong>
    </div>
  </section>;
}

function ThemeCards() {
  const [prefs, setPref] = usePreferences();
  return <div className="theme-cards" role="radiogroup" aria-label="Theme" onKeyDown={moveRadio}>
    {THEMES.map(theme => <button type="button" role="radio" tabIndex={prefs.theme === theme.value ? 0 : -1} key={theme.value} aria-checked={prefs.theme === theme.value}
      className={'theme-card' + (prefs.theme === theme.value ? ' selected' : '')} onClick={() => setPref('theme', theme.value)}>
      <span className="theme-art" data-art={theme.value} aria-hidden="true"><Icon as={theme.icon} size={20}/></span>
      <span className="theme-card-label">{theme.label}{prefs.theme === theme.value && <Icon as={Check} size={14}/>}</span>
    </button>)}
    <Glide to="chosen"/>
  </div>;
}

export function AppearancePanel() {
  const [prefs, setPref] = usePreferences();
  const squircle = typeof CSS !== 'undefined' && CSS.supports('corner-shape', 'squircle');
  const restore = <K extends typeof APPEARANCE_KEYS[number]>(key: K) => setPref(key, PREFERENCE_DEFAULTS[key]);
  const weather = useWeather();
  const resetAppearance = () => {
    weather.change(false);
    APPEARANCE_KEYS.forEach(restore);
  };
  const changed = weather.active || APPEARANCE_KEYS.some(key => prefs[key] !== PREFERENCE_DEFAULTS[key]);
  return <div className="panel-stack">
    <ScopeNote scope="device"/>
    <LivePreview/>
    <Block anchor="theme" title="Theme">
      <div className="card panel-card"><ThemeCards/><p className="field-hint">System follows your device setting.</p></div>
      <WeatherSetting/>
    </Block>
    <Block anchor="glass" title="Liquid Glass">
      <div className="card panel-card"><ul className="toggle-list"><li><span>Glass on the bottom bar and header</span><Toggle label="Liquid Glass" checked={prefs.glass} onChange={v => setPref('glass', v)}/></li></ul>
        <div className="range-field">
          <span className="range-head"><label htmlFor="glass-clarity">Clarity</label><output htmlFor="glass-clarity" aria-hidden="true">{prefs.glassClarity}%</output></span>
          <input id="glass-clarity" type="range" min={0} max={100} step={5} value={prefs.glassClarity} disabled={!prefs.glass}
            aria-valuetext={`${prefs.glassClarity}%`} aria-describedby="glass-clarity-hint" onChange={e => setPref('glassClarity', Number(e.target.value))}/>
          <span className="fine-print" id="glass-clarity-hint">Lower is frostier. Higher shows more of what is behind.</span>
        </div>
        <p className="fine-print">Some devices show a soft frost instead. Your device’s reduced transparency setting turns glass off.</p></div>
    </Block>
    <Block anchor="corners" title="Shape">
      <Choice<Corners> label="Corner style" value={prefs.corners} onChange={v => setPref('corners', v)} options={[{value: 'default', label: 'Default'}, {value: 'squircle', label: 'Squircle'}]}
        note={squircle ? 'Squircle softens the corners.' : 'This browser can’t draw squircles yet, so you see the default corners.'}/>
    </Block>
    <Block anchor="text" title="Text">
      <Choice<TextSize> label="Text size" value={prefs.textSize} onChange={v => setPref('textSize', v)} options={[{value: 'default', label: 'Default'}, {value: 'large', label: 'Large'}, {value: 'larger', label: 'Larger'}]}
        note="You can also zoom in with your browser."/>
      <Choice<DisplayFont> label="Typeface" value={prefs.font} onChange={v => setPref('font', v)} options={[{value: 'nunito', label: 'Nunito'}, {value: 'system', label: 'System'}]}
        note="System uses your device font."/>
    </Block>
    <Block anchor="density" title="Layout">
      <Choice<Density> label="Display density" value={prefs.density} onChange={v => setPref('density', v)} options={[{value: 'comfortable', label: 'Comfortable'}, {value: 'compact', label: 'Compact'}]}
        note="Compact fits more on the screen. Buttons stay easy to tap."/>
    </Block>
    <Block anchor="motion" title="Motion & sound">
      <div className="card panel-card"><ul className="toggle-list">
        <li><span>Reduce motion</span><Toggle label="Reduce motion" checked={prefs.reduceMotion} onChange={v => setPref('reduceMotion', v)}/></li>
        <li><span>Startup animation</span><Toggle label="Startup animation" disabled={prefs.reduceMotion} checked={prefs.intro && !prefs.reduceMotion} onChange={v => setPref('intro', v)}/></li>
        <li><span>Sound effects</span><Toggle label="Sound effects" checked={prefs.sounds} onChange={v => setPref('sounds', v)}/></li></ul>
        <p className="fine-print">Your device’s reduced motion setting also applies. Sounds play only after you tap something.</p>
        <FilmReplay/></div>
    </Block>
    <div><button type="button" className={'button secondary' + (changed ? '' : ' is-idle')} aria-disabled={!changed} onClick={() => { if (changed) resetAppearance(); }}><Icon as={RotateCcw} size={16}/> Reset appearance</button></div>
  </div>;
}
