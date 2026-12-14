import type {CSSProperties, ReactNode} from 'react';

/**
 * Layout-matched loading placeholders. Each mirrors the screen it stands in for (same cards, rows
 * and proportions), so content replaces it without moving. One status label per region for screen
 * readers; the shapes themselves are hidden from assistive technology.
 */

/** One placeholder shape. `w`/`h` accept any CSS length; round makes a circle of size h. */
export function Bone({w = '100%', h = 12, r, round = false}: {w?: string | number; h?: number; r?: number; round?: boolean}) {
  const size = (v: string | number) => typeof v === 'number' ? v + 'px' : v;
  const style = {'--w': round ? size(h) : size(w), '--h': size(h), '--r': round ? '50%' : r !== undefined ? r + 'px' : undefined} as CSSProperties;
  return <span className="bone" style={style}/>;
}

export function LoadingRegion({label, className = '', children}: {label: string; className?: string; children: ReactNode}) {
  return <div className={('skel ' + className).trim()} role="status" aria-busy="true">
    <span className="visually-hidden">{label}</span>
    <div className="skel-body" aria-hidden="true">{children}</div>
  </div>;
}

/** Varied but deterministic widths, so lists don't look stamped. */
const WIDTHS = ['62%', '48%', '71%', '55%', '66%', '44%'] as const;
const widthAt = (i: number): string => WIDTHS[i % WIDTHS.length] ?? '60%';

/** List rows: avatar or icon tile, two text lines, an amount and a status pill on the right. */
export function RowsSkeleton({rows = 5, shape = 'circle', end = true}: {rows?: number; shape?: 'circle' | 'tile'; end?: boolean}) {
  return <div className="skel-rows">{Array.from({length: rows}, (_, i) => <div className="skel-row" key={i} style={{'--i': i} as CSSProperties}>
    {shape === 'circle' ? <Bone round h={40}/> : <Bone w={40} h={40} r={12}/>}
    <span className="skel-lines"><Bone w={widthAt(i)} h={13}/><Bone w="34%" h={10}/></span>
    {end && <span className="skel-end"><Bone w={84} h={14}/><Bone w={54} h={18} r={999}/></span>}
  </div>)}</div>;
}

export function ListSkeleton({label, rows = 5, shape = 'circle'}: {label: string; rows?: number; shape?: 'circle' | 'tile'}) {
  return <LoadingRegion label={label} className="card list-card"><Bone w={120} h={14}/><RowsSkeleton rows={rows} shape={shape}/></LoadingRegion>;
}

export function KpisSkeleton({count = 3}: {count?: number}) {
  return <div className={'kpis kpis-' + count}>{Array.from({length: count}, (_, i) => <div className="kpi skel-kpi" key={i}>
    <Bone w={36} h={36} r={12}/><span className="skel-lines"><Bone w="56%" h={10}/><Bone w="72%" h={18}/></span>
  </div>)}</div>;
}

/** Home overview: total card with figure and trend, four figures, recent invoices. */
export function HomeSkeleton() {
  return <LoadingRegion label="Loading your overview" className="skel-stack">
    <div className="home-grid">
      <div className="card total skel-total"><Bone w="38%" h={12}/><Bone w="64%" h={34} r={10}/><Bone w="46%" h={11}/><Bone h={64} r={14}/></div>
      <KpisSkeleton count={4}/>
    </div>
    <div className="card list-card"><Bone w={140} h={14}/><RowsSkeleton rows={4} shape="tile"/></div>
  </LoadingRegion>;
}

/** Invoice or client detail: header block, figures, line items. */
export function DetailSkeleton({label}: {label: string}) {
  return <LoadingRegion label={label} className="skel-stack">
    <div className="card skel-detail-head"><Bone round h={56}/><span className="skel-lines"><Bone w="52%" h={20} r={8}/><Bone w="36%" h={11}/></span><Bone w={72} h={24} r={999}/></div>
    <KpisSkeleton count={3}/>
    <div className="card list-card"><Bone w={110} h={14}/><RowsSkeleton rows={4} shape="tile"/></div>
  </LoadingRegion>;
}

/** Settings panel: a grouped card of label/value rows. */
export function PanelSkeleton({label, rows = 4}: {label: string; rows?: number}) {
  return <LoadingRegion label={label} className="card skel-panel">{Array.from({length: rows}, (_, i) => <div className="skel-panel-row" key={i}>
    <span className="skel-lines"><Bone w={widthAt(i)} h={13}/><Bone w="30%" h={10}/></span><Bone w={64} h={22} r={999}/>
  </div>)}</LoadingRegion>;
}

/** Templates: search, type selector, tile grid and a sheet preview. */
export function TemplatesSkeleton() {
  return <LoadingRegion label="Loading templates" className="skel-stack">
    <Bone h={46} r={14}/>
    <Bone w={120} h={18}/>
    <div className="skel-tiles">{[0, 1, 2, 3].map(i => <div className="card skel-tile" key={i}><span className="skel-sheet"><Bone h={10} w="40%"/><Bone h={6}/><Bone h={6} w="80%"/></span><Bone w="64%" h={13}/><Bone w="40%" h={10}/></div>)}</div>
  </LoadingRegion>;
}

/** Templates: paper-shaped tiles matching the design gallery, so nothing shifts when designs arrive. */
export function DesignsSkeleton() {
  return <LoadingRegion label="Loading templates" className="designs-grid skel-designs">
    {[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="skel-design"><Bone h={200} r={14}/><Bone w="60%" h={14}/></div>)}
  </LoadingRegion>;
}

/** A sheet of paper being prepared (document previews). */
export function PaperSkeleton({label}: {label: string}) {
  return <LoadingRegion label={label} className="skel-paper"><Bone w="34%" h={12}/><Bone w="58%" h={26} r={8}/><Bone h={8}/><Bone h={8} w="86%"/><Bone h={8} w="70%"/><span className="skel-gap"/><Bone h={30} r={8}/><Bone h={8} w="92%"/><Bone h={8} w="76%"/><Bone h={36} w="48%" r={8}/></LoadingRegion>;
}

/** Route-level fallback while a screen's code loads: page title, then a list card. */
export function RouteSkeleton() {
  return <LoadingRegion label="Loading" className="skel-stack">
    <div className="skel-page-head"><span className="skel-lines"><Bone w={180} h={34} r={10}/><Bone w={220} h={12}/></span></div>
    <div className="card list-card"><RowsSkeleton rows={4}/></div>
  </LoadingRegion>;
}
