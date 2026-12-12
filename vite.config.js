import {defineConfig, loadEnv} from 'vite'
import {readFileSync} from 'node:fs'
import {check} from './config.mjs'

export default defineConfig(({mode,command})=>{
  const env=loadEnv(mode,process.cwd(),'VITE_')
  const issue=check(env.VITE_SUPABASE_URL,env.VITE_SUPABASE_PUBLISHABLE_KEY)
  if(command==='build'&&mode!=='lan'&&issue)throw Error(issue)
  return {
    define:{
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(issue?'':env.VITE_SUPABASE_URL),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify(issue?'':env.VITE_SUPABASE_PUBLISHABLE_KEY),
      __CONFIG_ERROR__:JSON.stringify(issue)
    },
    plugins:[{
      name:'license-notices',
      apply:'build',
      generateBundle(){
        const libs=['@fontsource-variable/manrope','lucide','@supabase/supabase-js']
        const source=libs.map(name=>name+'\n'+readFileSync('node_modules/'+name+'/LICENSE','utf8')).join('\n\n')
        this.emitFile({type:'asset',fileName:'licenses.txt',source})
      }
    }]
  }
})
