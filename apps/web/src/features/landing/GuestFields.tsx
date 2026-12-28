import {Plus, Trash} from 'lucide-react';
import {useRef} from 'react';
import {AmountField} from '../../components/ui/AmountField';
import {EXACT, PERCENT, QUANTITY, readAmount, type AmountRule} from '../../lib/amount';
import {localToday} from '../../lib/format';
import {lineRule} from '../../lib/lineAmounts';
import {currencies} from '../../lib/markets';
import {PAYMENT_TERMS} from '../../lib/preferences';
import type {GuestInvoice} from './guestInvoice';

const terms = [0, ...PAYMENT_TERMS] as const;
const emptyItem = () => ({description: '', quantity: '1', unit_price: ''});

export function emptyInvoice(): GuestInvoice {
  return {sender:'', client:'', number:'', currency:'PHP', payment_terms_days:30,
    issue_date:localToday(), tax_percent:'0', items:[emptyItem()]};
}

// AmountField keeps recognized numbers as exact decimals. A currency change must never reinterpret a price.
function problem(text: string, rule: AmountRule): string {
  if (!text) return '';
  const read = readAmount(text, rule, EXACT);
  if ('problem' in read) return read.problem;
  return read.value === text ? '' : 'Check the decimal places.';
}

export function ready(invoice: GuestInvoice): boolean {
  const {sender, client, number, issue_date, currency, tax_percent, items} = invoice;
  return Boolean(sender.trim() && client.trim() && number.trim() && /^\d{4}-\d{2}-\d{2}$/.test(issue_date) &&
    !problem(tax_percent, PERCENT) && items.every(({description, quantity, unit_price}) =>
      description.trim() && quantity && unit_price && !problem(quantity, QUANTITY) && !problem(unit_price, lineRule('unit_price', currency))));
}

export function GuestFields({invoice, change, busy}: {
  invoice: GuestInvoice; change: (invoice: GuestInvoice) => void; busy: boolean;
}) {
  const {items, currency} = invoice;
  const lastDescription = useRef<HTMLInputElement>(null);
  const price = lineRule('unit_price', currency);
  const update = (values: Partial<GuestInvoice>) => change({...invoice, ...values});
  function add() {
    update({items:[...items, emptyItem()]});
    requestAnimationFrame(() => lastDescription.current?.focus());
  }
  return <fieldset className="guest-form form-stack" disabled={busy}>
    <div className="guest-fields">
      <label className="field"><span className="field-label">Your name or business</span>
        <input autoComplete="off" maxLength={120} value={invoice.sender} onChange={event=>update({sender:event.target.value})}/></label>
      <label className="field"><span className="field-label">Client name</span>
        <input autoComplete="off" maxLength={120} value={invoice.client} onChange={event=>update({client:event.target.value})}/></label>
    </div>
    <div className="guest-fields">
      <label className="field"><span className="field-label">Invoice number</span>
        <input autoComplete="off" maxLength={80} placeholder="INV-001" value={invoice.number} onChange={event=>update({number:event.target.value})}/></label>
      <label className="field"><span className="field-label">Issue date</span>
        <input autoComplete="off" type="date" value={invoice.issue_date} onChange={event=>update({issue_date:event.target.value})}/></label>
    </div>
    <div className="guest-fields guest-options">
      <label className="field"><span className="field-label">Payment terms</span>
        <select value={invoice.payment_terms_days} onChange={event=>update({payment_terms_days:terms.find(days=>String(days)===event.target.value)!})}>
          {terms.map(days=><option key={days} value={days}>{days ? days+' days' : 'On receipt'}</option>)}
        </select></label>
      <label className="field"><span className="field-label">Currency</span>
        <select value={currency} onChange={event=>update({currency:event.target.value})}>
          {currencies.map(({code})=><option key={code}>{code}</option>)}
        </select></label>
      <AmountField label="Tax (%)" value={invoice.tax_percent} placeholder="0" rule={PERCENT}
        problem={problem(invoice.tax_percent,PERCENT)} onChange={tax_percent=>update({tax_percent})}/>
    </div>
    {items.map((item,index) => {
      const name = 'Item ' + (index + 1);
      const edit = (patch: Partial<typeof item>) => update({items:items.map((line,i)=>i === index ? {...line,...patch} : line)});
      return <div key={index} className="guest-item form-stack" role="group" aria-label={name}>
        <div className="guest-item-head">
          <h3>{name}</h3>
          {items.length > 1 && <button type="button" className="icon-button" aria-label={'Remove item '+(index+1)}
            onClick={()=>update({items:items.filter((_,i)=>i !== index)})}><Trash size={18} aria-hidden="true"/></button>}
        </div>
        <label className="field"><span className="field-label">Description</span>
          <input autoComplete="off" maxLength={200} ref={index === items.length - 1 ? lastDescription : null}
            value={item.description} onChange={event=>edit({description:event.target.value})}/></label>
        <div className="guest-fields">
          <AmountField label="Quantity" value={item.quantity} rule={QUANTITY}
            problem={problem(item.quantity,QUANTITY)} onChange={quantity=>edit({quantity})}/>
          <AmountField label="Unit price" value={item.unit_price} rule={price}
            problem={problem(item.unit_price,price)} onChange={unit_price=>edit({unit_price})}/>
        </div>
      </div>;
    })}
    {items.length < 10 && <button type="button" className="button secondary" onClick={add}><Plus size={17} aria-hidden="true"/>Add item</button>}
  </fieldset>;
}
