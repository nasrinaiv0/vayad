import {defineConfig,loadEnv} from 'vite';

export default defineConfig(({mode})=>{
  const env=loadEnv(mode,process.cwd(),['NEXT_PUBLIC_SUPABASE_','VITE_SUPABASE_']);
  return {
    define:{
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(env.VITE_SUPABASE_URL??env.NEXT_PUBLIC_SUPABASE_URL??''),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify(env.VITE_SUPABASE_PUBLISHABLE_KEY??env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY??''),
    },
    server:{host:'127.0.0.1',proxy:{'/api':{target:'http://127.0.0.1:8765',changeOrigin:true}}},
    build:{
      target:'es2022',
      // Keep the SDK cacheable when a release only changes screens.
      rolldownOptions:{output:{codeSplitting:{groups:[
        {name:'supabase',test:/node_modules[\\/]@supabase[\\/]/},
      ]}}},
    },
  };
});
