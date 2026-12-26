import {useId, useState, type CSSProperties} from 'react';
import {brandDesign, handPalette} from '../../design/brand';
import type {Palette, TemplateSpec} from '../../design/spec';
import {COLOURS} from './looks';

interface Pair {name: string; palette: Palette}
const isUsed = (a: Palette, b: Palette) => a.primary === b.primary && a.metal === b.metal;

/** Colours from the logo, from a small set, or picked by hand. Words on them always stay readable. */
export function ColourSection({design, logo, onChange}: {design: TemplateSpec; logo: readonly string[]; onChange: (palette: Palette) => void}) {
  const {palette} = design;
  // What was picked, before a colour that is hard to read on was moved.
  const [picked, setPicked] = useState<{main: string; accent: string} | null>(null);
  const branded = brandDesign(design, logo).palette;
  const pairs: Pair[] = [...(logo.length && brandDesign(design, logo) !== design ? [{name: 'From your logo', palette: branded}] : []),
    ...COLOURS.map(({name, main, accent}) => ({name, palette: handPalette(palette, main, accent).palette}))];
  const chosen = pairs.find(pair => isUsed(pair.palette, palette));
  const main = picked?.main ?? palette.primary, accent = picked?.accent ?? palette.metal;
  const adjusted = picked !== null && handPalette(palette, main, accent).adjusted;

  function pick(next: {main: string; accent: string}) {
    setPicked(next);
    onChange(handPalette(palette, next.main, next.accent).palette);
  }
  return <>
    <div role="group" aria-labelledby="customise-colours" className="customise-part">
      <h3 id="customise-colours">Colours <span>{chosen?.name ?? 'Your own'}</span></h3>
      <div className="customise-swatches">{pairs.map(pair => <button type="button" key={pair.name} className="customise-swatch" aria-label={pair.name} title={pair.name}
        aria-pressed={pair === chosen} style={{'--main': pair.palette.primary, '--accent-line': pair.palette.metal} as CSSProperties}
        onClick={() => { setPicked(null); onChange(pair.palette); }}><span aria-hidden="true"/></button>)}</div>
    </div>
    <div role="group" aria-label="Pick your own colours" className="customise-own">
      <OwnColour label="Main colour" value={main} onChange={value => pick({main: value, accent})}/>
      <OwnColour label="Line colour" value={accent} onChange={value => pick({main, accent: value})}/>
    </div>
    <p className="fine-print customise-note" role="status">{adjusted ? 'Adjusted a little, so the words on it stay easy to read.' : ''}</p>
  </>;
}

function OwnColour({label, value, onChange}: {label: string; value: string; onChange: (value: string) => void}) {
  const id = useId();
  return <div className="customise-colour"><input id={id} type="color" value={value.toLowerCase()} onChange={event => onChange(event.target.value.toUpperCase())}/><label htmlFor={id}>{label}</label></div>;
}
