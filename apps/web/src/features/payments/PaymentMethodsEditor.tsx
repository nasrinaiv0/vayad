import type {PaymentMethod} from '../design/scan';

export interface PaymentMethodsEditorProps {
  value: readonly PaymentMethod[];
  /** Always a complete, valid list of at most three methods. */
  onChange: (next: PaymentMethod[]) => void;
  disabled?: boolean;
}

/** Up to three ways to be paid, each with a name, details and an optional QR code. */
export function PaymentMethodsEditor({value}: PaymentMethodsEditorProps) {
  return <ul className="payment-methods">{value.map(method => <li key={method.name}><strong>{method.name}</strong> {method.details}</li>)}</ul>;
}
