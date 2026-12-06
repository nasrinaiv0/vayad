import {createBrowserClient} from '@supabase/ssr';

const url=import.meta.env.VITE_SUPABASE_URL;
const publishable=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const workspace=typeof url==='string' && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  typeof publishable==='string' && publishable.startsWith('sb_publishable_')
  ? createBrowserClient(url,publishable,{auth:{detectSessionInUrl:false},cookieOptions:{sameSite:'lax',secure:window.location.protocol==='https:'}}):null;
