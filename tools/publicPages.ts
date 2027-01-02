import {PLANE, PLANE_VIEWBOX} from '../apps/web/src/components/ui/brandPlane.ts';
import {labelled, updatedOn} from '../apps/web/src/components/ui/readingText.ts';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import type {Plugin} from 'vite';
import documents from '../contracts/policies/documents.json' with {type:'json'};

const font=readFileSync(createRequire(import.meta.url).resolve('@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2'));
/** The same rules as in the app, so a policy looks alike in both places. */
const styles=readFileSync(new URL('../apps/web/src/styles/reading.css',import.meta.url));
const pages = [
  ['terms','terms-of-service','Terms'],
  ['privacy','privacy-policy','Privacy'],
  ['retention','retention','Retention'],
  ['delete-account','delete-account','Delete account'],
  ['support','support','Support'],
] as const;
const escapeText=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const contacts=(text:string)=>escapeText(text).replace(/(?:support|dpo)@nasrinai\.com/g,
  email=>`<a href="mailto:${email}">${email}</a>`);
const paragraphs=(body:string)=>body.split('\n\n').map(paragraph=>{
  const {label,text}=labelled(paragraph);
  return `<p>${label && `<strong>${escapeText(label)}</strong>`}${contacts(text)}</p>`;
}).join('\n');

const action=(href:string,label:string)=>`<a class="reader-action" href="${href}">${label}</a>`;
/** What to open after reading an answer. */
const NEXT:Readonly<Partial<Record<string,string>>>={
  'Where do I start?':action('/#invoices','Open Invoices'),
  'How do I use a template?':action('/#templates','Sign in to view templates'),
};
/** Help by topic, in the order of the document. Every answer opens in place, without a script. */
function answers() {
  const topics=[...new Set(documents.support.sections.map(section=>section.topic))];
  return topics.map((topic,i)=>`<section class="reader-topic" aria-labelledby="topic-${i+1}">
    <h2 id="topic-${i+1}">${escapeText(topic)}</h2>
    <div class="reader-card reader-answers">${documents.support.sections.filter(section=>section.topic===topic).map(section=>`<details>
      <summary><h3>${escapeText(section.heading)}</h3></summary>
      ${paragraphs(section.body)}${NEXT[section.heading] ?? ''}
    </details>`).join('\n')}</div>
  </section>`).join('\n');
}

function render([path,id]:typeof pages[number]) {
  const doc=documents[id];
  const title=escapeText(doc.title);
  const help=id==='support';
  const policy=path==='terms' || path==='privacy' || path==='retention';
  const links=pages.map(([route,,label])=>`<a href="/${route}"${path===route?' aria-current="page"':''}>${label}</a>`);
  const actions=path==='delete-account' ? `<div class="actions">
    <a class="reader-action primary" href="/#settings/delete">Request account deletion</a>
    <a class="reader-action" href="/#local/settings/data">Clear local data</a>
  </div>` : '';
  const index=doc.sections.map((section,i)=>`<li><a href="#section-${i+1}">${escapeText(section.heading)}</a></li>`).join('');
  const body=help ? answers() : doc.sections.map((section,i)=>`<section class="reader-card">
    <h2 tabindex="-1" id="section-${i+1}"><span class="reader-number" aria-hidden="true">${i+1}.</span> ${escapeText(section.heading)}</h2>
    ${paragraphs(section.body)}${i===0?actions:''}
  </section>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="referrer" content="no-referrer">
  <title>${title} · Vayad by NasrinAI</title>
  <link rel="icon" href="/vayad-dispatch.svg?v=2" sizes="any" type="image/svg+xml">
  <link rel="apple-touch-icon" sizes="180x180" href="/logo/apple-touch-icon.png?v=2">
  <link rel="stylesheet" href="/reading.css">
  <link rel="stylesheet" href="/public-pages.css">
</head>
<body class="reading-surface">
  <a class="skip" href="#main">Skip to content</a>
  <header>
    <a class="brand" href="/"><svg viewBox="0 0 16 24" width="16" height="24" aria-hidden="true">
      <path d="m12 4-8 8 8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>Vayad</a>
    <nav aria-label="Help and legal">${links.slice(3).join('')}</nav>
  </header>
  <main tabindex="-1" id="main" class="reader">
    <div class="reader-card reader-heading">
      <div>
        <p class="reader-kicker">Vayad by NasrinAI</p>
        <h1 class="reader-title">${title}</h1>
        <span class="reader-note">${'version' in doc?updatedOn(doc.version):contacts('Short answers, by topic. For anything else, email support@nasrinai.com and a person will reply.')}</span>
      </div>
      <span class="reader-brand" aria-hidden="true">
        <svg viewBox="${PLANE_VIEWBOX}" width="34" height="34" focusable="false">
          <path transform="translate(13 10)" fill="#d1b939" d="${PLANE}"/>
          <path transform="translate(3 1)" fill="currentColor" d="${PLANE}"/>
        </svg>Vayad</span>
    </div>
    ${policy?`<nav class="reader-tabs" aria-label="Policy documents">${links.slice(0,3).join('')}</nav>
    <details class="reader-index"><summary>On this page</summary><ol>${index}</ol></details>`:''}
    ${body}
    <div class="reader-end">
      ${'version' in doc ? `<p>Version ${escapeText(doc.version)}</p>` : ''}
      <a href="#main">Back to top</a>
      ${path!=='delete-account'?'<a href="/delete-account">Account deletion</a>':''}
    </div>
  </main>
  <footer>Vayad by NasrinAI · ${contacts('support@nasrinai.com')}
    ${!policy?`<nav aria-label="Policy documents">${links.slice(0,3).join('')}</nav>`:''}
  </footer>
</body>
</html>`;
}

/** Serve a static, credential-free document at each listing URL, including when scripts are disabled. */
export function publicPages():Plugin {
  const html=new Map<string,string>(pages.map(entry=>['/'+entry[0],render(entry)]));
  return {
    name:'vayad-public-pages',
    configureServer(server) {
      server.middlewares.use((req,res,next)=>{
        const path=req.url?.split('?')[0]?.replace(/\/$/,'');
        if (path==='/reader-nunito.woff2') {
          res.setHeader('Content-Type','font/woff2');
          res.end(req.method==='HEAD'?undefined:font);
          return;
        }
        if (path==='/reading.css') {
          res.setHeader('Content-Type','text/css; charset=utf-8');
          res.end(req.method==='HEAD'?undefined:styles);
          return;
        }
        const page=path && html.get(path);
        if(!page || (req.method!=='GET' && req.method!=='HEAD'))return next();
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.end(req.method==='HEAD'?undefined:page);
      });
    },
    configurePreviewServer(server) {
      // Match the deployed directory URLs. Let Vite read the actual bundled
      // file, so a missing build artifact cannot be hidden by a fresh render.
      server.middlewares.use((req,_res,next)=>{
        const path=req.url?.split('?')[0]?.replace(/\/$/,'');
        if(path && html.has(path) && (req.method==='GET' || req.method==='HEAD')){
          req.url=path+'/index.html';
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({type:'asset',fileName:'reader-nunito.woff2',source:font});
      this.emitFile({type:'asset',fileName:'reading.css',source:styles});
      for(const [path,source] of html)this.emitFile({type:'asset',fileName:path.slice(1)+'/index.html',source});
    },
  };
}
