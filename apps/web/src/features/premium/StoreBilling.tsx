import {ExternalLink} from 'lucide-react';
import {android} from '../../utils/android';
import './storeBilling.css';

// A Vayad plan or a sign-in provider does not identify the store that billed the user.
const stores = [
  {name: 'Apple', manage: 'https://apps.apple.com/account/subscriptions', refund: 'https://reportaproblem.apple.com/'},
  {name: 'Google Play', manage: 'https://play.google.com/store/account/subscriptions', refund: 'https://support.google.com/googleplay/workflow/9813244'},
];

export function StoreBilling() {
  return <details className="store-billing">
    <summary>Cancellation &amp; refunds</summary>
    <p>Choose the store on your receipt and sign in with the account you paid with.
      Deleting Vayad doesn’t cancel a subscription or request a refund.</p>
    {stores.map(store => <div className="store-actions" key={store.name}>
      <strong>{store.name}</strong>
      <div>
        {([['Manage or cancel', store.manage], ['Request a refund', store.refund]] as const).map(([action, url]) =>
          <a key={url} href={url} target={android ? undefined : '_blank'} rel="noopener noreferrer">
            {action}<span className="visually-hidden"> with {store.name}</span><ExternalLink size={14} aria-hidden="true"/>
          </a>
        )}
      </div>
    </div>)}
  </details>;
}
