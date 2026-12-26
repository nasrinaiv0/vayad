import {CalendarCheck, CalendarClock, CircleCheck, Clock, FolderOpen, GitBranch, ListChecks, MailClock, MessageCircle, ShieldCheck, UserPlus, Users, type LucideIcon} from 'lucide-react';
import type {CSSProperties} from 'react';
import {Icon} from '../../components/ui/primitives';
import {PlusSoft} from '../../components/ui/SoftIcons';
import {MAP, MAP_BOXES, MAP_WIRES, type MapBox, type MapIcon, type MapWire} from './scenes';
import './map.css';

/** The icons of the Automation page. */
const ICONS: Record<MapIcon, LucideIcon> = {folder: FolderOpen, before: CalendarClock, due: CalendarCheck, overdue: Clock, person: UserPlus, group: Users, all: ListChecks, check: GitBranch, paid: CircleCheck, review: MessageCircle, mail: MailClock};
const OUTCOMES: ReadonlySet<MapIcon> = new Set<MapIcon>(['paid', 'review', 'mail']);
const seconds = (value: number) => `${value}s`;

/** The two strokes beside an icon that rings. */
function Waves() {
  return <svg className="map-waves" viewBox="-24 -24 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M10.4-17A20 20 0 0 1 17-10.4"/><path d="M-10.4-17A20 20 0 0 0-17-10.4"/></svg>;
}

/** What a box shows: its icon in a circle, its words, and for an outcome the pill under them. */
function Face({box, lit}: {box: MapBox; lit?: boolean}) {
  return <span className={lit ? 'map-face map-lit' : 'map-face'}>
    <span className="map-icon">{!lit && box.hit !== undefined && !OUTCOMES.has(box.icon) && <i className="map-fill"/>}<span><Icon as={ICONS[box.icon]} size={20}/></span>{lit === (OUTCOMES.has(box.icon) || undefined) && box.hit !== undefined && <Waves/>}</span>
    <b>{box.label}</b>{box.note && <small>{box.note}</small>}
  </span>;
}

function Box({box}: {box: MapBox}) {
  const {icon, column, top, height, width, shows, hit} = box;
  const place = {'--x': MAP.middle + column * MAP.reach - width / 2, '--y': top, '--w': width, '--h': height, '--shows': seconds(shows), ...hit !== undefined && {'--hit': seconds(hit)}} as CSSProperties;
  return <div className="map-box" data-box={icon} data-row={OUTCOMES.has(icon) ? 'outcome' : undefined} data-hit={hit !== undefined || undefined} style={place}>
    {icon === 'check' && <i className="map-wash"/>}
    <Face box={box}/>{OUTCOMES.has(icon) && hit !== undefined && <Face box={box} lit/>}
  </div>;
}

/** The left arm of a line. The right one is the same arm in a mirror. */
function Arm({wire: {joins, top, bend, end}, right}: {wire: MapWire; right?: boolean}) {
  const reach = MAP.reach, b = bend - top, h = end - top;
  const path = joins ? `M0 0V${b - 6}Q0 ${b} 6 ${b}H${reach - 6}Q${reach} ${b} ${reach} ${b + 6}V${h}` : `M${reach} 0V${b - 6}Q${reach} ${b} ${reach - 6} ${b}H6Q0 ${b} 0 ${b + 6}V${h}`;
  return <svg className={right ? 'map-arm map-right' : 'map-arm'} viewBox={`0 0 ${reach} ${h}`} fill="none" stroke="currentColor" strokeWidth="1.2"><path d={path}/></svg>;
}

function Wire({wire}: {wire: MapWire}) {
  const {joins, top, bend, end, shows, run} = wire;
  const place = {'--y': top, '--h': end - top, '--b': bend - top, '--shows': seconds(shows)} as CSSProperties;
  return <div className="map-wire" data-joins={joins || undefined} style={place}>
    <span className="map-grey"><Arm wire={wire}/><i/><Arm wire={wire} right/></span>
    {run.map(({from, to, side}) => <span key={from} className="map-run" data-side={side} style={{'--from': seconds(from), '--take': seconds(to - from)} as CSSProperties}>
      {side !== 1 && <Arm wire={wire}/>}{side === undefined && <i/>}{side !== -1 && <Arm wire={wire} right/>}
      {([-1, 0, 1] as const).filter(way => side === undefined || way === side).map(way => <em key={way} data-way={way} style={{'--way': way} as CSSProperties}/>)}
    </span>)}
  </div>;
}

/** Where the round plus buttons of the app stand on the first line. The last one is pressed. */
const PLUSES = [11, 124, 237, 350] as const;

/** The map of the Automation page, as large as in the app and in the same words. Its places and times come from scenes.ts. */
export function AppMap() {
  return <div className="app-map" style={{'--fill': seconds(MAP.fill), '--ring': seconds(MAP.ring), '--reach': MAP.reach, '--circle': MAP.circle} as CSSProperties}>
    <p className="map-title">Group Invoice Collection</p><span className="map-badge">Preview only</span>
    {MAP_WIRES.map(wire => <Wire key={wire.top} wire={wire}/>)}
    {MAP_BOXES.map(box => <Box key={box.icon} box={box}/>)}
    {PLUSES.map(x => <span key={x} className="map-plus" style={{'--x': x} as CSSProperties}>{x === PLUSES[3] && <i/>}<PlusSoft size={14}/></span>)}
    <p className="map-foot"><Icon as={ShieldCheck} size={14}/><span>Unpaid preview · No live messages are sent.</span></p>
  </div>;
}
