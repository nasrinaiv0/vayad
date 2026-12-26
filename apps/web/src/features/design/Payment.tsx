import {useMemo} from 'react';
import {qrShape, scanTarget, type PaymentMethod} from './scan';

function Qr({code, name, pictured, caption}: {code: string; name: string; pictured: boolean; caption?: string}) {
  const {size, path} = useMemo(() => qrShape(code), [code]);
  return <figure className="pi-qr">
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={name} shapeRendering="crispEdges">
      {/* Scanners need a light edge. The paper is one, a background picture may not be. */}
      {pictured && <path d={`M-3-3h${size + 6}v${size + 6}h${-size - 6}z`} fill="#fff"/>}<path d={path} fill="#000"/></svg>
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

const Method = ({method: {name, details}}: {method: PaymentMethod}) => <><strong>{name}</strong>{details && <p>{details}</p>}</>;
const title = <h3>Payment details</h3>;

/** QR codes in one column with their details beside them, left of the total on every design. */
export function Payment({methods, text, payment, website, sample, pictured}: {
  methods: readonly PaymentMethod[]; text: string; payment: string; website: string; sample: boolean; pictured: boolean;
}) {
  const [first] = methods;
  const found = useMemo(() => scanTarget(payment, website), [payment, website]);
  if (methods.length > 1 && methods.some(m => m.code)) {
    return <div className="pi-stack">{methods.map((method, i) => <div key={i} className="pi-pay">
      {method.code && <Qr code={method.code} name={`QR code: pay with ${method.name}`} pictured={pictured}/>}
      <div className="pi-paytext">{i === 0 && title}<Method method={method}/></div>
    </div>)}</div>;
  }
  const target = first ? first.code ? {code: first.code, label: 'Scan to pay'} : null : found;
  return <div className="pi-pay">
    {target && <Qr code={target.code} pictured={pictured} caption={target.label} name={`QR code: ${target.label.toLowerCase()}${first ? ' with ' + first.name : ', ' + target.code}`}/>}
    {!target && sample && !first && <figure className="pi-qr is-empty"><span>QR code</span><figcaption>Your payment QR code</figcaption></figure>}
    {(first || text || sample) && <div className="pi-paytext">{title}
      {first ? methods.map((method, i) => <Method key={i} method={method}/>) : <p>{text || 'Your bank or payment details'}</p>}</div>}
  </div>;
}
