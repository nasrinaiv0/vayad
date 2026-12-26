import {bottomLayers, fieldPath, FRAME, PAGE, REVERSED, topLayers, type Layer} from './artwork';
import {backdropStrength} from './brand';
import type {LogoMark} from './logoMark';
import {onColour, type Palette, type Shape, type TemplateSpec} from './spec';

/** Artwork behind the text stays a hint. The server PDF uses the same values. */
const WATERMARK = 0.12, IN_FIELD = 0.3, LINES_IN_FIELD = 0.15, LINES_ON_PAPER = 0.09;

function paint(ink: string | undefined, palette: Palette): string {
  const inks: Record<string, string> = palette;
  return ink ? inks[ink] ?? 'none' : 'none';
}

function Layers({layers, palette, clip}: {layers: readonly Layer[]; palette: Palette; clip?: string}) {
  return <>{layers.map((l, i) => <path key={i} d={l.d} fill={paint(l.fill, palette)} stroke={paint(l.stroke, palette)} strokeWidth={l.width ?? 0}
    opacity={l.opacity ?? 1} {...(l.clip && clip ? {clipPath: `url(#${clip})`} : {})}/>)}</>;
}

/** Generated shapes, each confined to its zone box (0-100 units), coloured by palette slot only. */
function Shapes({shapes, zone, palette, box, strength = 1}: {shapes: readonly Shape[]; zone: Shape['zone']; palette: Palette; box: readonly [number, number, number, number]; strength?: number}) {
  const own = shapes.filter(s => s.zone === zone);
  if (!own.length) return null;
  return <svg x={box[0]} y={box[1]} width={box[2]} height={box[3]} viewBox="0 0 100 100" preserveAspectRatio="none" overflow="hidden">
    {own.map((s, i) => <path key={i} d={s.d} fill={paint(s.fill, palette)} stroke={paint(s.stroke, palette)}
      strokeWidth={s.stroke_width ?? 0} vectorEffect="non-scaling-stroke" opacity={(s.opacity ?? 1) * strength}/>)}
  </svg>;
}

/** The logo's lines in one colour: the picture is white, and the filter tints it. */
function Engraving({id, href, box, colour, opacity, clip}: {id: string; href: string; box: readonly [number, number, number, number]; colour: string; opacity: number; clip?: string}) {
  return <g opacity={opacity} {...(clip ? {clipPath: `url(#${clip})`} : {})}>
    <filter id={id} colorInterpolationFilters="sRGB"><feFlood floodColor={colour}/><feComposite in2="SourceAlpha" operator="in"/></filter>
    <image href={href} x={box[0]} y={box[1]} width={box[2]} height={box[3]} preserveAspectRatio="xMidYMid meet" filter={`url(#${id})`}/>
  </g>;
}

/** Everything behind the text: the field, its ornament, the logo's faint lines and the foot of the page. */
export function Artwork({design, mark, id, plain}: {design: TemplateSpec; mark: LogoMark | null; id: string; plain: boolean}) {
  const p = design.palette, shapes = design.shapes ?? [];
  const field = fieldPath(design), reversed = mark?.light === true;
  const clip = 'f' + id, strength = backdropStrength(design);
  const {width, height, header, footer} = PAGE;
  const title = onColour(field && reversed ? p.secondary : p.primary, p);
  return <>
    <svg className="pi-art pi-art-page" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <Shapes shapes={shapes} zone="watermark" palette={p} box={[46, 107, 118, 118]} strength={WATERMARK * strength}/>
      {mark?.lines && strength > 0 && !plain && !shapes.some(s => s.zone === 'watermark') &&
        <Engraving id={'w' + id} href={mark.lines} box={[59, 128, 92, 92]} colour={p.primary} opacity={LINES_ON_PAPER * strength}/>}
      {design.layout === 'frame' && <path d={FRAME} fill="none" stroke={p.metal} strokeWidth=".5"/>}
    </svg>
    <svg className="pi-art pi-art-top" viewBox={`0 0 ${width} 64`} aria-hidden="true">
      <clipPath id={clip}><path d={field || REVERSED}/></clipPath>
      {reversed && <path d={REVERSED} fill={p.primary}/>}
      {field && <path d={field} fill={reversed ? p.secondary : p.primary}/>}
      <Shapes shapes={shapes} zone="corner_tl" palette={p} box={[0, 0, 60, 60]} strength={WATERMARK}/>
      <g {...(field ? {clipPath: `url(#${clip})`} : {})}><Shapes shapes={shapes} zone="header" palette={p} box={[122, 0, 88, header]} strength={IN_FIELD}/></g>
      <Layers layers={topLayers(design)} palette={p} clip={clip}/>
      {/* Without a coloured ground the title stands on clean paper: cut off there, the logo would leave a hard edge. */}
      {mark?.lines && (field || reversed) && <Engraving id={'h' + id} href={mark.lines} box={[146, -4, 72, 72]} colour={title} opacity={LINES_IN_FIELD} clip={clip}/>}
    </svg>
    <svg className="pi-art pi-art-bottom" viewBox={`0 0 ${width} ${footer}`} aria-hidden="true">
      <Layers layers={bottomLayers(design)} palette={p}/>
      <Shapes shapes={shapes} zone="footer" palette={p} box={[0, 42, width, 18]} strength={IN_FIELD}/>
      <Shapes shapes={shapes} zone="corner_br" palette={p} box={[150, 0, 60, 60]} strength={WATERMARK}/>
    </svg>
  </>;
}
