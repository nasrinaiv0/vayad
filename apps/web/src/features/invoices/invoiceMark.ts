import type {SnapshotFields} from '../../lib/snapshotFields';

/** Older drafts stored this in place of a name that was never given. */
const PLACEHOLDER = 'Your business';

/** What tops the invoice: the logo, or the business's or person's name. Null when the draft has neither. */
export function invoiceMark({sender, presentation}: SnapshotFields): {kind: 'logo' | 'name'} | null {
  if (presentation?.logo_png) return {kind: 'logo'};
  const name = (sender?.name || presentation?.sender_label || '').trim();
  return name && name !== PLACEHOLDER ? {kind: 'name'} : null;
}
