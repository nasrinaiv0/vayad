/** Text rules shared by the app, the public pages and their tests. */

const DATE = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

/** A version starts with its date, so the date a reader sees can't differ from it. */
export const updatedOn = (version: string) => 'Updated ' + DATE.format(new Date(version.slice(0, 10) + 'T00:00:00Z'));

/** "Brazil: you can ask…" gives its first words as a label, so people find their own line. */
export function labelled(paragraph: string): {label: string; text: string} {
  const label = /^[^.:?!]{2,60}:(?= )/.exec(paragraph)?.[0] ?? '';
  return {label, text: paragraph.slice(label.length)};
}
