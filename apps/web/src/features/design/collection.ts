import {useEffect, useMemo, useState} from 'react';
import {getJson, isObject} from '../../lib/api';
import {android} from '../../utils/android';
import type {PremiumContent} from './PremiumInvoice';
import {isTemplateSpec, type TemplateSpec} from './spec';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {emptyProfile, useProfile} from '../../lib/profile';
import {previewContent} from '../onboarding/preview';
import {brandDesign} from './brand';

/** The trading name and logo only. Banking and contact details stay out of the gallery. */
export function useDesignPreview(): PremiumContent {
  const {state} = useProfile();
  const profile = state.status === 'ready' ? state.profile : null;
  const logo = useDraftLogoUrl(profile?.logo ?? '');
  return previewContent({...emptyProfile('personal'), name: profile?.name || 'Your business'}, logo);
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

/** The built-in Vayad premium collection in the business's logo colours (public previews, no AI call). */
export function useDesignCollection(attempt = 0): Collection {
  const [state, setState] = useState<Collection>({status: 'loading'});
  const {state: saved} = useProfile();
  const colours = saved.status === 'ready' ? saved.profile?.brandColours : undefined;
  useEffect(() => {
    const controller = new AbortController();
    setState({status: 'loading'});
    loadCollection(controller.signal)
      .then(r => { if (!controller.signal.aborted) setState({status: 'ready', designs: r.designs}); })
      .catch(() => { if (!controller.signal.aborted) setState({status: 'unavailable'}); });
    return () => controller.abort();
  }, [attempt]);
  return useMemo(() => state.status === 'ready' && colours?.length
    ? {status: 'ready', designs: state.designs.map(design => brandDesign(design, colours))} : state, [state, colours]);
}
