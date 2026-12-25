import {useId, type KeyboardEvent, type CSSProperties, type ReactNode} from 'react';
import {Search, X} from 'lucide-react';
import {Glide} from './Glide';
import {Icon, type IconType} from './ActionIcons';
import {avatarHue, initials} from '../../lib/format';
import {useLargeTitle} from '../../lib/pageTitle';
import {STATUS_LABEL, type InvoiceStatus} from '../../lib/workspace';

export {Icon, type IconType};

/** Status is always text + tone; color is never the only signal. */
export function StatusChip({status}: {status: InvoiceStatus}) {
  return <span className={'status status-' + status}>{STATUS_LABEL[status]}</span>;
}

export function Badge({children, tone = 'neutral'}: {children: ReactNode; tone?: 'neutral' | 'accent' | 'positive' | 'warning' | 'danger'}) {
  return <span className={'badge badge-' + tone}>{children}</span>;
}

export function Kpi({label, value, tone = 'default', hint, icon, onClick}: {onClick?: () => void; label: string; value: string; tone?: 'default' | 'positive' | 'warning' | 'danger'; hint?: string; icon?: IconType}) {
  const className = 'kpi' + (icon ? ' with-icon' : '');
  const contents = <>
    {icon && <span className={'kpi-icon tone-' + tone}><Icon as={icon} size={19}/></span>}
    <span className="kpi-text">
      <span className="kpi-label">{label}</span>
      <strong className={'kpi-value tone-' + tone} style={{'--chars': value.length} as CSSProperties}>{value}</strong>
      {hint && <span className="kpi-hint">{hint}</span>}
    </span>
  </>;
  return onClick ? <button type="button" className={className} onClick={onClick}>{contents}</button> : <div className={className}>{contents}</div>;
}

export function Avatar({name, size = 'md'}: {name: string; size?: 'sm' | 'md' | 'lg'}) {
  return <span className={'avatar avatar-' + size} style={{'--hue': avatarHue(name)} as CSSProperties} aria-hidden="true">{initials(name)}</span>;
}

export function Skeleton({lines = 3, block = false}: {lines?: number; block?: boolean}) {
  return <div className={'skeleton-group' + (block ? ' block' : '')} aria-hidden="true">
    {Array.from({length: lines}, (_, i) => <span key={i} className="skeleton"/>)}
  </div>;
}

/** Approved Aries expressions used as empty-state art (static, decorative). */
export type AriesMood = 'happy' | 'curious' | 'cheerful' | 'calm' | 'proud' | 'relieved';

/**
 * A screen or list with nothing to show (owner direction, 23 December): the fox in a mood that fits, a title, one
 * line and at most one action, centred. `curious` looks for something, `happy` welcomes. `small` fits inside a card.
 * `level` keeps the headings in order: 1 when this is the whole page, 2 directly under the page's title.
 */
export function EmptyState({art = 'curious', title, children, action, tips, small = false, live = false, level = 3}: {
  art?: 'happy' | 'curious'; title: string; children?: ReactNode; action?: ReactNode; tips?: readonly string[]; small?: boolean; live?: boolean; level?: 1 | 2 | 3;
}) {
  const size = small ? 84 : 120;
  const Title = `h${level}` as const;
  return <div className={'empty' + (small ? ' empty-small' : '')} role={live ? 'status' : undefined}>
    <span className="empty-art" aria-hidden="true"><img src={art === 'curious' ? '/fox/working.webp' : '/fox/welcome.webp'} alt="" width={size} height={size} decoding="async"/></span>
    <Title>{title}</Title>
    {children && <p>{children}</p>}
    {action}
    {tips && tips.length > 0 && <ul className="empty-tips">{tips.map(t => <li key={t}>{t}</li>)}</ul>}
  </div>;
}

export function ErrorState({message, onRetry}: {message: string; onRetry: () => void}) {
  return <div className="empty" role="alert">
    <h3>Something went wrong</h3>
    <p>{message}</p>
    <button type="button" className="button secondary" onClick={onRetry}>Try again</button>
  </div>;
}

/** The large title of a page. The bar above shows a small copy once this one has scrolled away. */
export function PageHeader({title, subtitle, action, meta}: {title: string; subtitle?: ReactNode; action?: ReactNode; meta?: ReactNode}) {
  const heading = useLargeTitle(title);
  return <div className="page-header">
    <div className="page-title">
      <h1 ref={heading}>{title}</h1>
      {(subtitle || meta) && <div className="page-sub">{subtitle && <p>{subtitle}</p>}{meta}</div>}
    </div>
    {action && <div className="page-action">{action}</div>}
  </div>;
}

export function SectionHeader({title, subtitle, action, id}: {title: string; subtitle?: string; action?: ReactNode; id?: string}) {
  return <div className="section-header">
    <div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
    {action}
  </div>;
}

export function SearchField({label, value, onChange, placeholder, autoFocus = false}: {label: string; value: string; onChange: (value: string) => void; placeholder: string; autoFocus?: boolean}) {
  return <label className="search-field">
    <Icon as={Search} size={18}/>
    <span className="visually-hidden">{label}</span>
    {/* Named explicitly: the clear button shares the label and must not become part of the field's name. */}
    <input type="search" aria-label={label} data-autofocus={autoFocus || undefined} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} autoComplete="off" spellCheck={false}/>
    {value && <button type="button" className="clear" aria-label={'Clear ' + label.toLowerCase()} onClick={() => onChange('')}><Icon as={X} size={16}/></button>}
  </label>;
}

export function Chips<T extends string>({label, options, value, onChange}: {label: string; options: ReadonlyArray<{value: T; label: string; count?: number}>; value: T; onChange: (value: T) => void}) {
  return <div className="chips" role="group" aria-label={label}>
    {options.map(option => <button type="button" key={option.value} className="chip" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
      {option.label}{option.count !== undefined && <span className="chip-count">{option.count}</span>}
    </button>)}
  </div>;
}

export function moveRadio(event: KeyboardEvent<HTMLDivElement>) {
  const step = ['ArrowDown','ArrowRight'].includes(event.key) ? 1 : ['ArrowUp','ArrowLeft'].includes(event.key) ? -1 : 0;
  if (!step) return;
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role=radio]:enabled')];
  const current = radios.findIndex(button => button === event.target);
  if (current < 0) return;
  event.preventDefault();
  const next = radios[(current + step + radios.length) % radios.length];
  next?.focus();
  next?.click();
}

export function Segmented<T extends string>({label, options, value, onChange, disabled = false}: {label: string; disabled?: boolean; options: ReadonlyArray<{value: T; label: string}>; value: T; onChange: (value: T) => void}) {
  // An alternate scenario can be selected outside this group. Keep its
  // first radio keyboard-accessible without implying it is selected.
  const index = options.findIndex(option => option.value === value);
  return <div className="segmented" role="radiogroup" onKeyDown={moveRadio} aria-label={label} style={{'--count': options.length} as CSSProperties}>
    {options.map((option,i) => <button type="button" role="radio" disabled={disabled} tabIndex={i === Math.max(0, index) ? 0 : -1} key={option.value} aria-checked={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}
    <Glide to="chosen"/>
  </div>;
}

export {Toggle, SwitchRow} from './Toggle';

export function FictionalLabel() {
  return <span className="fictional" title="Values come from the demo engine with fictional clients">Fictional sample data</span>;
}
