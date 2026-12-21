import type {draftPayload, Totals} from './draft';

type Input = ReturnType<typeof draftPayload>;
const quantity = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?$/;
const price = /^(0|[1-9][0-9]{0,8})(\.[0-9]{1,4})?$/;
const percent = /^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)$/;

function scaled(text:string, rule:RegExp, digits:number):bigint|null {
  if (!rule.test(text)) return null;
  const [whole, fraction='']=text.split('.');
  if (/[1-9]/.test(fraction.slice(digits))) return null;
  return BigInt(whole! + fraction.slice(0,digits).padEnd(digits,'0'));
}

// Inputs are nonnegative. Apply half-up rounding at each line boundary, never to a floating-point sum.
const rounded = (numerator:bigint, denominator:bigint) => (numerator + denominator/2n) / denominator;

/** Display only in the isolated local editor. Never used to save, issue, charge, send or generate a PDF.
 * The Python contract tests exercise every calculation currency against the signed service.
 */
export function localEstimate({items,currency}:Input, digits:number|null): Totals|null {
  if (digits===null || !Number.isInteger(digits) || digits<0 || digits>4 || !items.length || items.length>100) return null;
  const scale=10n**BigInt(digits);
  const format=(amount:bigint)=>digits===0?String(amount):
    String(amount/scale)+'.'+String(amount%scale).padStart(digits,'0');
  let subtotal=0n, discounts=0n, taxable=0n, taxes=0n;
  const lines:Totals['lines']=[];
  for (const item of items) {
    if (!item.description.trim() || [...item.description.trim()].length>200 || [...item.unit].length>16 ||
        /[\x00-\x1f\x7f]/.test(item.description+item.unit)) return null;
    const qty=scaled(item.quantity,quantity,3), unit=scaled(item.unit_price,price,digits);
    const reduction=scaled(item.discount_percent,percent,2), rate=scaled(item.tax_percent,percent,2);
    if (!qty || unit===null || reduction===null || rate===null) return null;
    const gross=rounded(qty*unit,1000n);
    const discount=item.discount_amount===undefined?rounded(gross*reduction,10000n):
      reduction===0n ? scaled(item.discount_amount,price,digits) : null;
    if (discount===null || discount>gross) return null;
    const after=gross-discount;
    const tax=rounded(after*rate,10000n+(item.tax_inclusive?rate:0n));
    const net=after-(item.tax_inclusive?tax:0n);
    lines.push({gross:format(gross),discount:format(discount),tax:format(tax),net:format(net),total:format(net+tax)});
    subtotal+=gross;
    discounts+=discount;
    taxable+=net;
    taxes+=tax;
  }
  const total=taxable+taxes;
  if (total>999999999999n*scale) return null;
  return {kind:'provisional',currency,lines,subtotal:format(subtotal),discount_total:format(discounts),
    taxable_total:format(taxable),tax_total:format(taxes),total:format(total)};
}
