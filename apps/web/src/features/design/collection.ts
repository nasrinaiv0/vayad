import {useEffect, useState} from 'react';
import {getJson, isObject} from '../../lib/api';
import {android} from '../../utils/android';
import type {PremiumContent} from './PremiumInvoice';
import {isTemplateSpec, type TemplateSpec} from './spec';

import {emptyProfile, useProfile} from '../../lib/profile';
import {previewContent} from '../onboarding/preview';

/** Include the trading name only. Keep banking and contact fields out of the gallery. */
export function useDesignPreview(): PremiumContent {
  const {state} = useProfile();
  return previewContent({...emptyProfile('personal'), name:(state.status === 'ready' && state.profile?.name) || 'Your business'}, null);
}

export type Collection = {status: 'loading'} | {status: 'ready'; designs: TemplateSpec[]} | {status: 'unavailable'};
const isCollection = (v: unknown): v is {designs: TemplateSpec[]} =>
  isObject(v) && Array.isArray(v.designs) && v.designs.length > 0 && v.designs.every(isTemplateSpec);

// The installed app can show the service's bundled artwork before sign-in
// without contacting the live API. This grants no right to apply a design.
async function loadCollection(signal: AbortSignal) {
  if (!android) return getJson('/api/v1/designs/collection', isCollection, signal);
  const templates = await import('../../../../../contracts/templates/premium-collection.json');
  const result: unknown = {designs:Object.values(templates.default)};
  if (!isCollection(result)) throw new Error('Invalid template collection.');
  return result;
}

/** The built-in Vayad premium collection (public previews; no personal data, no AI call). */
export function useDesignCollection(attempt = 0): Collection {
  const [state, setState] = useState<Collection>({status: 'loading'});
  useEffect(() => {
    const controller = new AbortController();
    setState({status: 'loading'});
    loadCollection(controller.signal)
      .then(r => { if (!controller.signal.aborted) setState({status: 'ready', designs: r.designs}); })
      .catch(() => { if (!controller.signal.aborted) setState({status: 'unavailable'}); });
    return () => controller.abort();
  }, [attempt]);
  return state;
}
