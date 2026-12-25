import {isPanel, needsPlan, PANEL_ALIAS, PANEL_TITLE, SETTINGS, type PanelId, type SettingRow} from './settingsCatalog';

/** A row that answers a search. `block` is the part of its page that was asked for, when there is one. */
export interface SettingHit { row: SettingRow; block?: PanelId }
export interface SettingHits { title: string; hits: SettingHit[] }

/** Words that say nothing about which setting is meant, as in "how do I turn off sounds". */
const SMALL_WORDS = new Set(('a an and are at can change do does edit find for from get how i in is it me my of off on or our please see set ' +
  'setting settings show the their this to turn use vayad want what when where with you your').split(' '));

const wordsOf = (text: string) => text.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** "log out" and "sign out" must keep their second word, so small words are dropped only when others remain. */
function askedWords(query: string): string[] {
  const all = wordsOf(query);
  const telling = all.filter(word => !SMALL_WORDS.has(word));
  return telling.length ? telling : all;
}

/** The start of a word is enough, and "sounds" finds "sound". */
const covers = (asked: readonly string[], text: string) => {
  const offered = wordsOf(text);
  return asked.every(word => {
    const start = word.length > 3 ? word.replace(/s$/, '') : word;
    return offered.some(candidate => candidate.startsWith(start));
  });
};

const ALIASES = Object.entries(PANEL_ALIAS).flatMap(([id, target]) => isPanel(id) ? [{id, panel: target.panel}] : []);

/** Who is asking. A search never leads to a page or block this person can't use. */
interface Asker { paid: boolean; signedIn: boolean; demo: boolean }

function hit(row: SettingRow, asked: readonly string[], {paid, demo}: Asker): SettingHit[] {
  if (covers(asked, row.label)) return [{row}];
  const {kind} = row;
  // The list's date range is a setting of the sample workspace only.
  const offered = (id: PanelId) => (paid || !needsPlan(id)) && (demo || id !== 'range');
  const block = kind.type === 'panel'
    ? ALIASES.find(alias => alias.panel === kind.panel && offered(alias.id) && covers(asked, PANEL_TITLE[alias.id])) : undefined;
  if (block) return [{row, block: block.id}];
  return covers(asked, [row.label, row.sub, row.keywords].join(' ')) ? [{row}] : [];
}

/** The index without a query, or every setting that matches all the words of one. */
export function findSettings(query: string, asker: Asker): SettingHits[] {
  const asked = askedWords(query);
  return SETTINGS.map(({title, rows}) => ({title, hits: rows.flatMap((row): SettingHit[] => {
    if (!asker.paid && needsPlan(row.id)) return [];
    if (row.kind.type === 'log-out' && !asker.signedIn) return [];
    if (asked.length) return hit(row, asked, asker);
    // Free has no in-app alerts to choose from yet, so its page is found by search only.
    return row.nested || (row.id === 'notifications' && !asker.paid) ? [] : [{row}];
  })})).filter(section => section.hits.length);
}
