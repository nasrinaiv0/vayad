import type {CSSProperties} from 'react';
import {formatCompact, formatMonth} from '../../lib/format';

interface Point { month: string; collected_minor: number }

/** Minimal line chart of monthly collections; the accessible name carries every value. */
export function TrendChart({series, currency}: {series: readonly Point[]; currency: string}) {
  if (series.length < 2) return null;
  const width = 320;
  const height = 64;
  const pad = 6;
  const max = Math.max(...series.map(p => p.collected_minor), 1);
  const min = 0; // Financial charts start at zero so small changes are not exaggerated.
  const span = max;
  const x = (i: number) => pad + (i * (width - pad * 2)) / (series.length - 1);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const path = smoothPath(series.map((p, i) => [x(i), y(p.collected_minor)] as const));
  const last = series[series.length - 1]!;
  const label = 'Collections by month: ' + series.map(p => `${formatMonth(p.month)} ${formatCompact(currency, p.collected_minor)}`).join(', ');
  return <svg className="trend" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
    <line x1="0" x2={width} y1={height * 0.33} y2={height * 0.33} className="trend-grid"/>
    <line x1="0" x2={width} y1={height * 0.72} y2={height * 0.72} className="trend-grid"/>
    <path d={path} className="trend-line" vectorEffect="non-scaling-stroke"/>
    <circle cx={x(series.length - 1)} cy={y(last.collected_minor)} r="3.5" className="trend-dot"/>
  </svg>;
}

/** Month labels under a trend line. */
export function MonthAxis({series}: {series: readonly Point[]}) {
  return <div className="month-axis" aria-hidden="true" style={{'--count': series.length} as CSSProperties}>{series.map(p => <span key={p.month}>{formatMonth(p.month)}</span>)}</div>;
}

/** Monotone cubic (Fritsch–Carlson) path: smooth corners without overshooting real values. */
function smoothPath(points: ReadonlyArray<readonly [number, number]>): string {
  const n = points.length;
  const dx = (i: number) => points[i + 1]![0] - points[i]![0];
  const slope = (i: number) => (points[i + 1]![1] - points[i]![1]) / dx(i);
  const m: number[] = points.map((_, i) => i === 0 ? slope(0) : i === n - 1 ? slope(n - 2) : 0);
  for (let i = 1; i < n - 1; i++) {
    const a = slope(i - 1), b = slope(i);
    m[i] = a * b <= 0 ? 0 : (3 * (dx(i - 1) + dx(i))) / ((2 * dx(i) + dx(i - 1)) / a + (dx(i) + 2 * dx(i - 1)) / b);
  }
  let d = `M${points[0]![0].toFixed(1)},${points[0]![1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]!, [x1, y1] = points[i + 1]!, h = dx(i) / 3;
    d += ` C${(x0 + h).toFixed(1)},${(y0 + m[i]! * h).toFixed(1)} ${(x1 - h).toFixed(1)},${(y1 - m[i + 1]! * h).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return d;
}
