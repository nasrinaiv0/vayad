import type {PremiumContent} from '../design/PremiumInvoice';
import {InvoicePaper} from '../invoices/InvoicePaper';

/** "PHP 12,096.50" as the plain number the standard page formats itself. */
const plain = (text: string | null): string | null => /-?\d[\d,]*(?:\.\d+)?$/.exec(text ?? '')?.[0].replace(/,/g, '') ?? null;

/** The free Standard invoice. A sample shows no amounts, because only the owner supplies them. */
export function StandardPage({content}: {content: PremiumContent}) {
  const {seller, sample = false} = content;
  return <InvoicePaper number={content.number} status={sample ? 'Preview' : ''} seller={seller.name} logo={sample ? null : seller.logo} client={content.client}
    currency={content.currency} issueDate={null} dueDate={null} draft={!sample} subtotal={plain(content.subtotal)} discount={plain(content.discount)}
    beforeTax={plain(content.beforeTax ?? null)} tax={plain(content.tax)} total={plain(content.total)}
    lines={content.lines.map(line => ({description: line.description, detail: line.detail, amount: plain(line.amount) ?? ''}))}/>;
}
