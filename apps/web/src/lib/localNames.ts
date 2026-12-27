import {language} from './i18n';
import {countries, currencies} from './markets';

/* Names of countries and currencies in the language of the app. The browser knows them. English keeps the names of the
   official lists, and stays searchable in every language, like the code. */

export interface LocalName {code: string; name: string; also?: readonly string[]}

/** What people type when they don't know the official name. */
const COMMON: Readonly<Record<string, readonly string[]>> = {
  AE: ['UAE', 'Dubai', 'Emirates'], BA: ['Bosnia'], CD: ['Congo Kinshasa', 'DRC'], CG: ['Congo Brazzaville'], CI: ['Ivory Coast'], CV: ['Cabo Verde'],
  CZ: ['Czech Republic'], FK: ['Falklands'], GB: ['UK', 'Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'], KP: ['DPRK'],
  KR: ['Republic of Korea'], MK: ['Macedonia'], MM: ['Burma'], NL: ['Holland'], PS: ['Palestine'], SZ: ['Swaziland'], TL: ['East Timor'],
  TR: ['Turkey'], US: ['USA', 'America'], VA: ['Holy See'],
};

function namer(type: 'region' | 'currency'): (code: string, english: string) => string {
  const {code: spoken} = language();
  if (spoken === 'en') return (_, english) => english;
  const names = new Intl.DisplayNames([spoken, 'en'], {type});
  return (code, english) => {
    const name = names.of(code);
    return name === undefined || name === code ? english : name;
  };
}

function named(list: ReadonlyArray<{code: string; name: string}>, type: 'region' | 'currency'): readonly LocalName[] {
  const nameOf = namer(type);
  return list.map(({code, name: english}) => {
    const name = nameOf(code, english), also = [...(name === english ? [] : [english]), ...(type === 'region' ? COMMON[code] ?? [] : [])];
    return also.length ? {code, name, also} : {code, name};
  });
}

export const countryNames = () => named(countries, 'region');
export const currencyNames = () => named(currencies, 'currency');
export function countryName(code: string): string {
  const english = countries.find(country => country.code === code)?.name;
  return english === undefined ? code : namer('region')(code, english);
}
export function currencyName(code: string): string {
  const english = currencies.find(currency => currency.code === code)?.name;
  return english === undefined ? code : namer('currency')(code, english);
}
