import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {useBackgroundUrl} from '../design/background';
import type {PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {TemplateCarousel} from '../templates/TemplateCarousel';
import {extraWords, withPayment} from './paymentWords';

/** The invoice's look, chosen from pages that already show this client and these items. */
export function DesignSheet({kept, fields, content, sellerName, onEdit, onPlans, onClose}: {
  kept: SnapshotFields; fields: SnapshotFields; content: PremiumContent; sellerName: string;
  onEdit: (change: (kept: SnapshotFields) => SnapshotFields) => void; onPlans: () => void; onClose: () => void;
}) {
  const [first] = useState(kept.presentation);
  const background = useBackgroundUrl(fields.presentation?.background ?? '');
  function use(design: TemplateSpec | null) {
    onEdit(now => {
      const presentation = {sender_label: sellerName, tagline: '', ...now.presentation, design,
        // The picture behind a page belongs to its design, so it returns together with it.
        background: design && design === first?.design ? first.background ?? null : null, catalog_template: null};
      return withPayment({...now, presentation}, now.payment_methods ?? [], extraWords(now));
    });
    onClose();
  }
  return <Dialog open onClose={onClose} title="Design" size="lg">
    <TemplateCarousel current={fields.presentation?.design ?? null} content={content} background={background} onUse={use} onUnlock={onPlans}/>
  </Dialog>;
}
