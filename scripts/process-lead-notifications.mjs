/** Manual D1 alternative to the scheduled Worker. Explicit --send + local secret required. */
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {getPlatformProxy} from 'wrangler';
import {processOperationsAlerts} from '../src/lib/marketing/operations-alerts.ts';
import {withCloudflareEnv} from '../src/lib/cloudflare/context.ts';
if(!process.argv.includes('--send')){
 console.log('Delivery disabled. Normal delivery runs in the scheduled Worker. --send requires approved recipients and a locally supplied RESEND_API_KEY.');
}else{
 if(process.env.A5_WRITE_FREEZE==='true'||process.env.A5_STAGING==='true')throw Error('Delivery is paused for migration or staging');
 const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
 const expected='2701092e-189c-4a2e-a9ed-91fbf3174b6a';
 if(config.account_id!=='315111a87fcb293ac0efd819b6e59147'||config.d1_databases?.find(v=>v.binding==='DB')?.database_id!==expected)throw Error('Unexpected A5 database');
 if(!process.env.RESEND_API_KEY||process.env.ENABLE_OPERATIONS_ALERTS!=='true')throw Error('Explicit delivery configuration is required');
 const dir=mkdtempSync(join(tmpdir(),'a5-alerts-'));
 let proxy;
 try{
  const path=join(dir,'wrangler.json');writeFileSync(path,JSON.stringify({name:'a5-delivery-cli',account_id:config.account_id,compatibility_date:config.compatibility_date,compatibility_flags:config.compatibility_flags,d1_databases:config.d1_databases.map(b=>({...b,migrations_dir:resolve('migrations/d1'),remote:true})),vars:config.vars}),{mode:0o600});
  proxy=await getPlatformProxy({configPath:path,persist:false,remoteBindings:true,envFiles:[]});
  const env={...config.vars,...proxy.env,RESEND_API_KEY:process.env.RESEND_API_KEY,ENABLE_OPERATIONS_ALERTS:'true'};
  const result=await withCloudflareEnv(env,()=>processOperationsAlerts(env));console.log(JSON.stringify(result));if(result.failed)process.exitCode=1;
 }finally{await proxy?.dispose();rmSync(dir,{recursive:true,force:true});}
}
