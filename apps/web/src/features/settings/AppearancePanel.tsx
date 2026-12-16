import {WeatherSetting} from '../weather/Weather';
import {Monitor, Moon, Sun, Check, RotateCcw} from 'lucide-react';
import {Badge, Icon, moveRadio, Segmented, Toggle, type IconType} from '../../components/ui/primitives';
import {formatDate, formatMinor} from '../../lib/format';
import {PREFERENCE_DEFAULTS, usePreferences, type Corners, type Density, type DisplayFont, type TextSize, type Theme, type Preferences} from '../../lib/preferences';
import {Block, Choice} from './SettingsParts';

const THEMES: ReadonlyArray<{value: Theme; label: string; icon: IconType}> = [
  {value: 'system', label: 'System', icon: Monitor}, {value: 'light', label: 'Light', icon: Sun}, {value: 'dark', label: 'Dark', icon: Moon},
];
/** Keys this page owns; "Reset appearance" restores exactly these and nothing else. */
const APPEARANCE_KEYS = ['theme', 'glass', 'refraction', 'corners', 'font', 'textSize', 'density', 'reduceMotion', 'intro', 'sounds'] as const satisfies ReadonlyArray<keyof Preferences>;

/** Sample row drawn with the live tokens, so every control below is visible as it changes. */
function LivePreview() {
  const [prefs] = usePreferences();
  return <section className="card panel-card appearance-preview" aria-label="Live preview">
    <div className="choice-head"><h2 className="choice-title">Preview</h2><Badge>Sample</Badge></div>
    <div className="preview-row">
      <span className="preview-icon" aria-hidden="true">V</span>
      <span className="preview-main"><strong>Sample invoice</strong><small>Due {formatDate('2026-12-31')}</small></span>
      <strong className="preview-amount">{formatMinor(prefs.homeCurrency, 125000, {cents: true})}</strong>
    </div>
    <div className="preview-actions"><span className="preview-pill">Primary action</span><span className="preview-pill ghost">Secondary</span></div>
  </section>;
}

function ThemeCards() {
  const [prefs, setPref] = usePreferences();
  return <div className="theme-cards" role="radiogroup" aria-label="Theme" onKeyDown={moveRadio}>
    {THEMES.map(theme => <button type="button" role="radio" tabIndex={prefs.theme === theme.value ? 0 : -1} key={theme.value} aria-checked={prefs.theme === theme.value}
      className={'theme-card' + (prefs.theme === theme.value ? ' selected' : '')} onClick={() => setPref('theme', theme.value)}>
      <span className={'theme-art theme-art-' + theme.value} aria-hidden="true"><Icon as={theme.icon} size={20}/></span>
      <span className="theme-card-label">{theme.label}{prefs.theme === theme.value && <Icon as={Check} size={14}/>}</span>
    </button>)}
  </div>;
}

export function AppearancePanel() {
  const [prefs, setPref] = usePreferences();
  const squircle = typeof CSS !== 'undefined' && CSS.supports('corner-shape', 'squircle');
  const restore = <K extends typeof APPEARANCE_KEYS[number]>(key: K) => setPref(key, PREFERENCE_DEFAULTS[key]);
  const resetAppearance = () => APPEARANCE_KEYS.forEach(restore);
  const changed = APPEARANCE_KEYS.some(key => prefs[key] !== PREFERENCE_DEFAULTS[key]);
  return <div className="panel-stack appearance-panel">
    <LivePreview/>
    <Block anchor="theme" title="Theme" scope="device">
      <div className="card panel-card"><ThemeCards/><p className="fine-print">System follows your device setting.</p></div>
      <WeatherSetting/>
    </Block>
    <Block anchor="glass" title="Liquid Glass" scope="device">
      <div className="card panel-card"><ul className="toggle-list"><li><span>Translucent dock and composer</span><Toggle label="Liquid Glass" checked={prefs.glass} onChange={v => setPref('glass', v)}/></li></ul>
        <div className="range-field">
          <span className="range-head"><label htmlFor="glass-refraction">Refraction</label><output htmlFor="glass-refraction" aria-hidden="true">{prefs.refraction}%</output></span>
          <input id="glass-refraction" type="range" min={0} max={100} step={5} value={prefs.refraction} disabled={!prefs.glass}
            aria-valuetext={`${prefs.refraction}%`} aria-describedby="glass-refraction-hint" onChange={e => setPref('refraction', Number(e.target.value))}/>
          <span className="field-hint" id="glass-refraction-hint">How strongly the glass bends what passes beneath its edges. 100% is the full lens.</span>
        </div>
        <p className="fine-print">Automatically turned off when your device asks to reduce transparency. Refraction needs a Chromium-based browser; others show a soft frost.</p></div>
    </Block>
    <Block anchor="corners" title="Shape">
      <Choice<Corners> label="Corner style" value={prefs.corners} onChange={v => setPref('corners', v)} options={[{value: 'default', label: 'Default'}, {value: 'squircle', label: 'Squircle'}]}
        note={squircle ? 'Squircle uses smooth, continuous corners like iOS app icons.' : 'Squircle isn\'t supported by this browser yet, so default corners are shown.'}/>
    </Block>
    <Block anchor="text" title="Text">
      <Choice<TextSize> label="Text size" value={prefs.textSize} onChange={v => setPref('textSize', v)} options={[{value: 'default', label: 'Default'}, {value: 'large', label: 'Large'}, {value: 'larger', label: 'Larger'}]}
        note="Scales the app text. Browser zoom also works."/>
      <Choice<DisplayFont> label="Typeface" value={prefs.font} onChange={v => setPref('font', v)} options={[{value: 'nunito', label: 'Nunito'}, {value: 'system', label: 'System'}]}
        note="Changes the app typeface on this browser."/>
    </Block>
    <Block anchor="density" title="Layout">
      <Choice<Density> label="Display density" value={prefs.density} onChange={v => setPref('density', v)} options={[{value: 'comfortable', label: 'Comfortable'}, {value: 'compact', label: 'Compact'}]}
        note="Compact tightens spacing to show more at once. Touch targets stay at least 44 px. The five tabs stay within reach on every screen."/>
    </Block>
    <Block anchor="motion" title="Motion & sound" scope="device">
      <div className="card panel-card"><ul className="toggle-list">
        <li><span>Reduce motion</span><Toggle label="Reduce motion" checked={prefs.reduceMotion} onChange={v => setPref('reduceMotion', v)}/></li>
        <li><span>Startup animation</span><Toggle label="Startup animation" disabled={prefs.reduceMotion} checked={prefs.intro && !prefs.reduceMotion} onChange={v => setPref('intro', v)}/></li>
        <li><span>Sound effects</span><Toggle label="Sound effects" checked={prefs.sounds} onChange={v => setPref('sounds', v)}/></li></ul>
        <p className="fine-print">Reduce motion skips the opening animation and transitions. Vayad also respects your device settings. Sounds play only after you interact.</p></div>
    </Block>
    <div><button type="button" className="button secondary" disabled={!changed} onClick={resetAppearance}><Icon as={RotateCcw} size={16}/> Reset appearance</button></div>
  </div>;
}
