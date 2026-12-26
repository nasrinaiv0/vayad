import type {Plugin} from 'vite';

/** The two files behind the first words and the first amount. Without this they wait until the stylesheet is read. */
const FIRST = [/nunito-latin-wght-normal-[\w-]+\.woff2$/, /nunito-currency-[\w-]+\.woff2$/];

/** Only the names of the built files are known here, so the development page goes without. */
export function fontPreload(): Plugin {
  return {
    name: 'vayad-font-preload',
    transformIndexHtml: {order: 'post', handler(_, {bundle}) {
      if (!bundle) return [];
      const files = Object.keys(bundle);
      return FIRST.map(name => {
        const found = files.filter(file => name.test(file));
        const href = found[0];
        if (found.length !== 1 || !href) throw new Error('Expected one built font for ' + String(name));
        return {tag: 'link', attrs: {rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: '/' + href}, injectTo: 'head-prepend' as const};
      });
    }},
  };
}
