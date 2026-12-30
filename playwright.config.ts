import { defineConfig } from '@playwright/test';
// Optional local override for sandboxes that provide a preinstalled Chromium; CI leaves it unset.
const executablePath=process.env.PW_CHROMIUM_PATH;
// The Android shell ships minified assets. Run the tagged checks against a
// disposable bundle with synthetic auth, outside dist so it cannot be released.
const signedInServer=process.env.VAYAD_TEST_BUILD==='1'
 ? 'vite build --outDir build/packaged-tests && vite preview --bypass-lock --outDir build/packaged-tests --host 127.0.0.1 --port 4174 --strictPort'
 : 'vite --bypass-lock --port 4174 --strictPort';
export default defineConfig({
 testDir:'apps/web/tests',workers:1, retries:0, use:{baseURL:'http://127.0.0.1:4173',headless:true,
  // The startup intro is a user preference; suites turn it off and intro.spec.ts turns it back on.
  // The introduction film plays once per device; film.spec.ts starts without this mark.
  storageState:{cookies:[],origins:[{origin:'http://127.0.0.1:4173',localStorage:[{name:'vayad.preferences',value:JSON.stringify({intro:false})}]},
   {origin:'http://127.0.0.1:4174',localStorage:[{name:'vayad.film.seen',value:'1'}]}]},...(executablePath?{launchOptions:{executablePath}}:{})},
 webServer:[
  {env:{VAYAD_DEMO_FIXTURES:'1',VAYAD_BROWSER_TEST:'1'},command:'uv run --locked python -m uvicorn services.api.main:app --host 127.0.0.1 --port 8765',url:'http://127.0.0.1:8765/api/v1/health',reuseExistingServer:false},
  {env:{NEXT_PUBLIC_SUPABASE_URL:'https://vayad-fixture.supabase.co',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test_fixture'},command:'npm run dev -- --bypass-lock --mode fixtures --port 4173 --strictPort',url:'http://127.0.0.1:4173',reuseExistingServer:false},
  {env:{VITE_SUPABASE_URL:'https://vayad-fixture.supabase.co',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test_fixture'},command:signedInServer,timeout:120000,url:'http://127.0.0.1:4174',reuseExistingServer:false}
 ]
});
