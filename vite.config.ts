import {readFileSync} from 'node:fs';
import {publicPages} from "./tools/publicPages.ts";
import {appPreload,firstFiles} from './tools/appPreload.ts';
import {fontPreload} from './tools/fontPreload.ts';
import {underSecurityPolicy} from './tools/policyPlugin.ts';
import {execFileSync} from 'node:child_process';
import {defineConfig,loadEnv} from 'vite';

/** The commit this copy is built from. A copy without its history says so instead of guessing. */
function revision() {
  const deployed=process.env.VERCEL_GIT_COMMIT_SHA;
  if (deployed && /^[0-9a-f]{40}$/.test(deployed)) return deployed;
  try {
    return execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig(({mode})=>{
  const buildRevision = revision();
  const env=loadEnv(mode,process.cwd(),['NEXT_PUBLIC_SUPABASE_','VITE_SUPABASE_']);
  const url = env.VITE_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const publishable = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
  const publicKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(publishable) ? publishable : '';
  return {
    plugins:[publicPages(),underSecurityPolicy(),fontPreload(),appPreload(),{
      name:'vayad-revision',
      apply:'build',
      transformIndexHtml() {
        return [{tag: 'meta', attrs: {name: 'vayad-revision', content: buildRevision}}];
      },
    },{
      // Native builds can discover only the same publishable value delivered to browsers.
      name:'vayad-public-auth',
      generateBundle() {
        if (publicKey && url === 'https://zeuvupohuhhmlwhcomnb.supabase.co') {
          this.emitFile({type:'asset',fileName:'vayad-auth.json',source:JSON.stringify({publishable:publicKey})});
        }
      },
    }],
    cacheDir: mode === 'fixtures' ? 'node_modules/.vite-fixtures' : 'node_modules/.vite',
    define:{
      'import.meta.env.VITE_APP_VERSION':JSON.stringify(JSON.parse(readFileSync('package.json','utf8')).version),
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify(publicKey),
      'import.meta.env.VITE_REVISION':JSON.stringify(buildRevision.slice(0,8)),
    },
    // start.ts asks for the app itself, so the server is told to have it ready before the first page.
    server:{host:'127.0.0.1',warmup:{clientFiles:['./apps/web/src/main.tsx']},proxy:{'/api':{target:'http://127.0.0.1:8765',changeOrigin:true}}},
    build:{
      target:'es2022',
      // Keep the SDK and React cacheable when a release only changes screens.
      rolldownOptions:{output:{codeSplitting:{groups:[
        {name:'supabase',test:/node_modules[\\/]@supabase[\\/]/,priority:1},
        {name:'react',test:/node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,priority:1},
        {name:firstFiles(),includeDependenciesRecursively:false},
      ]}}},
    },
  };
});
