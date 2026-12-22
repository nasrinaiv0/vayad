import type {components} from '../schema';
import {isObject} from './api';
import type {Draft} from './draft';

export interface CatalogTemplate {
  id: string;
  name: string;
  orientation: components['schemas']['Preview']['orientation'];
  layout: components['schemas']['Selection']['design']['layout'];
}

export const STANDARD_ID = 'VAY-001';

// Historical snapshot IDs. They remain readable across upgrades and downgrades.
// Current plan access is separate from the original manifest.
const savedDesigns = new Map<string, Pick<CatalogTemplate, 'name' | 'layout'>>([
  [STANDARD_ID, {name: 'Classic consulting', layout: 'classic'}],
  ['VAY-002', {name: 'Corporate purple', layout: 'classic'}],
  ['VAY-004', {name: 'Cloud software', layout: 'classic'}],
  ['VAY-007', {name: 'Office supplies', layout: 'classic'}],
  ['VAY-010', {name: 'Retail red', layout: 'classic'}],
  ['VAY-012', {name: 'Home services', layout: 'classic'}],
  ['VAY-017', {name: 'Healthcare blue', layout: 'classic'}],
  ['VAY-018', {name: 'Education purple', layout: 'classic'}],
  ['VAY-023', {name: 'Legal services', layout: 'classic'}],
  ['VAY-090', {name: 'Accounting', layout: 'classic'}],
]);

/** Snapshots carry only an ID and orientation. Never restore CSS from stored data. */
export function catalogTemplateFromReference(value: unknown): CatalogTemplate | undefined {
  if (!isObject(value) || typeof value.id !== 'string' ||
      (value.orientation !== 'portrait' && value.orientation !== 'landscape')) return;
  const design = savedDesigns.get(value.id);
  if (design) return {id: value.id, orientation: value.orientation, ...design};
}

export function isCatalogTemplate(value: unknown): value is CatalogTemplate {
  const template = catalogTemplateFromReference(value);
  return !!template && isObject(value) && value.name === template.name && value.layout === template.layout;
}

export function catalogTemplateFor(draft: Draft, paid: boolean) {
  const saved = draft.snapshot?.presentation?.catalog_template;
  const requested = saved != null ? catalogTemplateFromReference(saved)
    : isCatalogTemplate(draft.catalogTemplate) ? draft.catalogTemplate : undefined;
  const locked = !paid && !!requested && requested.id !== STANDARD_ID;
  return {template: locked ? undefined : requested, locked};
}
