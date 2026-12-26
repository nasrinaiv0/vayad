import type {Draft, TotalsState} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {DesignedPaper} from '../design/DesignedPaper';
import {draftPaperLines} from './draftText';

export interface DraftPageProps {
  draft: Draft; fields: SnapshotFields; totals: TotalsState; due: string; branded: boolean; seller: string; logo: string | null;
}

/** The invoice page exactly as it stands, for the live preview and the review. */
export function DraftPage({draft, fields, totals, due, branded, seller, logo}: DraftPageProps) {
  const ready = totals.status === 'ready' ? totals.totals : null;
  const inclusive = draft.lines.some(line => line.tax_inclusive);
  return <DesignedPaper source={draft} fields={fields} branded={branded} number={fields.draft_number ?? ''} status="" seller={seller} logo={logo} client={draft.clientName} currency={draft.currency}
    issueDate={draft.issueDate} dueDate={due} lines={draftPaperLines(draft, totals)} subtotal={ready?.subtotal ?? null} discount={ready?.discount_total ?? null}
    beforeTax={inclusive ? ready?.taxable_total ?? null : null} tax={ready?.tax_total ?? null} total={ready?.total ?? null}/>;
}

export function EditorPreview(props: DraftPageProps) {
  return <aside className="editor-preview desk-only-block" aria-label="Live preview">
    <div className="card preview-card"><p className="block-title">Live preview</p><DraftPage {...props}/></div>
  </aside>;
}
