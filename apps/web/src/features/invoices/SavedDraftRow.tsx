import {FileText} from 'lucide-react';
import {Badge, Icon} from '../../components/ui/primitives';
import {formatDecimal} from '../../lib/format';
import {displayLocale} from '../../lib/preferences';
import type {SavedDraft} from '../account/privateWorkspace';

const savedOn = (row: SavedDraft) => new Date(row.created_at).toLocaleDateString(displayLocale(), {dateStyle: 'medium'});
export const savedAt = (row: SavedDraft) => new Date(row.created_at).toLocaleString(displayLocale(), {dateStyle: 'medium', timeStyle: 'short'});

/** A draft saved before Vayad kept whole documents has no client to name. */
export function draftTitle(row: SavedDraft): string {
  if (row.summary) return row.summary.client || 'No client yet';
  return `${row.currency} draft · ${row.items.length} ${row.items.length === 1 ? 'item' : 'items'}`;
}
const draftAmount = (row: SavedDraft) => row.summary && formatDecimal(row.currency, row.summary.total);
/** Revisions of one invoice share everything but the time. */
function draftDetail(row: SavedDraft): string {
  const note = row.earlier ? 'Opens as a copy' : row.complete ? '' : 'Items only';
  return [row.summary?.number, row.earlier ? savedAt(row) : savedOn(row), note].filter(Boolean).join(' · ');
}
/** Words people look a draft up by: who it is for, its number and its amount. */
export function draftMatches(row: SavedDraft, words: string): boolean {
  const term = words.trim().toLocaleLowerCase();
  return !term || [draftTitle(row), row.summary?.number, row.summary?.total, draftAmount(row)].some(text => text?.toLocaleLowerCase().includes(term));
}

/** One saved draft: whose it is, its number and date, its total, and in a list with folders its one status. */
export function SavedDraftRow({row, status, disabled, onOpen}: {row: SavedDraft; status?: string; disabled: boolean; onOpen: (row: SavedDraft) => void}) {
  const amount = draftAmount(row);
  return <button type="button" className="row" disabled={disabled} onClick={() => onOpen(row)}>
    <span className="row-icon"><Icon as={FileText} size={18}/></span>
    <span className="row-main"><strong dir="auto">{draftTitle(row)}</strong><small>{draftDetail(row)}</small></span>
    {(amount || status) && <span className="row-end">{amount && <strong className="amount">{amount}</strong>}{status && <Badge>{status}</Badge>}</span>}
  </button>;
}
