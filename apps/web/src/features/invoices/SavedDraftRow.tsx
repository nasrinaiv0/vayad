import {FileText} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {formatDecimal} from '../../lib/format';
import {displayLocale} from '../../lib/preferences';
import type {SavedDraft} from '../account/privateWorkspace';

export const savedAt = (row: SavedDraft) => new Date(row.created_at).toLocaleString(displayLocale(), {dateStyle: 'medium', timeStyle: 'short'});

/** A draft saved before Vayad kept whole documents has no client to name. */
function draftTitle(row: SavedDraft): string {
  if (row.summary) return row.summary.client || 'No client yet';
  return `${row.currency} draft · ${row.items.length} ${row.items.length === 1 ? 'item' : 'items'}`;
}
function draftDetail(row: SavedDraft): string {
  const note = row.earlier ? 'Earlier revision · Opens as a copy' : row.complete ? '' : 'Items only';
  return [row.summary?.number, savedAt(row), note].filter(Boolean).join(' · ');
}

/** One saved draft: whose it is, its number and date, and its total. */
export function SavedDraftRow({row, disabled, onOpen}: {row: SavedDraft; disabled: boolean; onOpen: (row: SavedDraft) => void}) {
  return <button type="button" className="row" disabled={disabled} onClick={() => onOpen(row)}>
    <span className="row-icon"><Icon as={FileText} size={18}/></span>
    <span className="row-main"><strong dir="auto">{draftTitle(row)}</strong><small>{draftDetail(row)}</small></span>
    {row.summary && <span className="row-end"><strong className="amount">{formatDecimal(row.currency, row.summary.total)}</strong></span>}
  </button>;
}
