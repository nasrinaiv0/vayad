import type {Plugin} from 'vite';
import documents from '../contracts/policies/documents.json' with {type:'json'};

const pages = [
  ['privacy','privacy-policy','Privacy'],
  ['terms','terms-of-service','Terms'],
  ['retention','retention','Retention'],
  ['delete-account','delete-account','Delete account'],
  ['support','support','Support'],
] as const;
const escapeText=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const email='<a href="mailto:support@nasrinai.com">support@nasrinai.com</a>';
const paragraph=(text:string)=>escapeText(text).replaceAll('support@nasrinai.com',email);

function render([path,id]:typeof pages[number]) {
  const doc=documents[id];
  const title=escapeText(doc.title);
  const nav=pages.map(([route,,label])=>`<a href="/${route}"${path===route?' aria-current="page"':''}>${label}</a>`).join('');
  const actions=path==='delete-account' ? `<div class="actions">
    <a class="primary" href="/#settings/delete">Request account deletion</a>
    <a href="/#local/settings/data">Clear local data</a>
  </div>` : path==='support' ? `<div class="actions">
    <a class="primary" href="mailto:support@nasrinai.com">Email support</a>
    <a href="/delete-account">Account deletion</a>
  </div>` : '';
  const index=doc.sections.map((section,i)=>`<li><a href="#section-${i+1}">${escapeText(section.heading)}</a></li>`).join('');
  const body=doc.sections.map((section,i)=>`<section>
    <h2 tabindex="-1" id="section-${i+1}">${escapeText(section.heading)}</h2>
    <p>${paragraph(section.body)}</p>${i===0?actions:''}
  </section>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="referrer" content="no-referrer">
  <title>${title} · Vayad by NasrinAI</title>
  <link rel="icon" href="/vayad-dispatch.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/public-pages.css">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header><a class="brand" href="/"><img alt="" src="/vayad-dispatch.svg" width="36" height="36">Vayad</a>
    <nav aria-label="Help and legal">${nav}</nav>
  </header>
  <main tabindex="-1" id="main">
    <h1>${title}</h1>
    ${'version' in doc ? `<p class="version">Draft for review · Version ${escapeText(doc.version)} · Pending approval</p>
    <details><summary>On this page</summary><ol>${index}</ol></details>` : ''}
    ${body}
    <a class="back" href="#main">Back to top</a>
  </main>
  <footer>Vayad by NasrinAI · ${email}</footer>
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
        const page=path && html.get(path);
        if(!page || (req.method!=='GET' && req.method!=='HEAD'))return next();
        res.setHeader('Content-Type','text/html; charset=utf-8');
        res.end(req.method==='HEAD'?undefined:page);
      });
    },
    generateBundle() {
      for(const [path,source] of html)this.emitFile({type:'asset',fileName:path.slice(1)+'/index.html',source});
    },
  };
}
