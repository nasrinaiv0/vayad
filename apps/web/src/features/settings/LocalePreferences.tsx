import type {ReactNode} from 'react';
import {ErrorState} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {SearchPicker, type PickerOption} from '../../components/ui/SearchPicker';
import {priceable, useSettingsCatalog, type SettingsCatalog} from '../../lib/catalog';
import {usePreferences} from '../../lib/preferences';

/* Country, language and home currency from GET /api/v1/settings/catalog, stored as ISO codes on this
   device. None of them changes what Vayad may do in a market: that comes from /settings/markets. */

function useCatalogPanel(render: (catalog: SettingsCatalog) => ReactNode, label: string) {
  const {state, retry} = useSettingsCatalog();
  if (state.status === 'loading') return <PanelSkeleton label={label} rows={2}/>;
  if (state.status === 'error') return <ErrorState message="The list of choices could not be loaded." onRetry={retry}/>;
  return render(state.catalog);
}

export function CountryPreference() {
  const [prefs, setPref] = usePreferences();
  return useCatalogPanel(catalog => <div className="card panel-card">
    <SearchPicker label="Country or region" value={prefs.country} placeholder="Search country or code"
      options={catalog.countries.map(c => ({code: c.code, name: c.name}))} onChange={code => setPref('country', code)}/>
    <p className="fine-print">Saved on this device as an ISO country code. It does not change which features are available in your market.</p>
  </div>, 'Loading countries');
}

export function LanguagePreference() {
  const [prefs, setPref] = usePreferences();
  return useCatalogPanel(catalog => {
    const translated = new Set<string>(catalog.ui_translation_languages);
    const options: PickerOption[] = catalog.languages.map(l => ({code: l.code, name: l.name, ...(translated.has(l.code) ? {note: 'App text available'} : {})}));
    return <div className="card panel-card">
      <SearchPicker label="Language" value={prefs.language} placeholder="Search language or code" options={options} onChange={code => setPref('language', code)}/>
      <p className="fine-print">{translated.has(prefs.language) ? 'Vayad’s text is shown in this language.'
        : 'Saved as your preferred language. Vayad’s text stays in English until a reviewed translation is available.'}</p>
    </div>;
  }, 'Loading languages');
}

export function CurrencyPreference() {
  const [prefs, setPref] = usePreferences();
  return useCatalogPanel(catalog => <div className="card panel-card">
    <SearchPicker label="Home currency" value={prefs.homeCurrency} placeholder="Search currency or code" onChange={code => setPref('homeCurrency', code)}
      options={catalog.currencies.map(c => ({code: c.code, name: c.name,
        ...(priceable(c) ? {} : {disabled: c.code !== prefs.homeCurrency, note: 'Not available for pricing'})}))}/>
    <p className="fine-print">Used for new drafts. Amounts use each currency’s own precision and are never added across currencies.</p>
  </div>, 'Loading currencies');
}
