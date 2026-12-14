/** Exact reviewed editorial manifest, native D1 transaction, dry-run by default. */
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {homedir} from 'node:os';
import type {D1Database} from '../src/lib/db/types.ts';
import {CONTENT_TARGET,sha256,utc,planContentRelease,readContentBaseline,verifyContentReadback,type Row,type Baseline} from './migration/content-release.ts';

const args=process.argv.slice(2);
if(args.includes('--help')){
 console.log('Usage: node --experimental-strip-types scripts/release-d1-content.ts --manifest <json> --review <json with sha256> [--apply | --reconcile] [--state-dir <private directory>]');
 process.exit(0);
}
const flags=new Set(['--manifest','--review','--state-dir','--apply','--reconcile']);
for(let i=0;i<args.length;i++){if(!flags.has(args[i]))throw Error('Unknown argument');if(!['--apply','--reconcile'].includes(args[i])){if(!args[i+1]||args[i+1].startsWith('--'))throw Error('Missing argument value');i++;}}
const option=(name:string)=>{const index=args.indexOf(name);return index<0?undefined:args[index+1];};
const manifestPath=option('--manifest'),reviewPath=option('--review');
if(!manifestPath||!reviewPath)throw Error('--manifest and --review are required');
if(args.includes('--apply')&&args.includes('--reconcile'))throw Error('Reconcile is read-only');
const raw=readFileSync(manifestPath,'utf8'),reviewRaw=readFileSync(reviewPath,'utf8');
const hash=sha256(raw),reviewHash=sha256(reviewRaw),review=JSON.parse(reviewRaw) as Row;
if(review.sha256!==hash)throw Error('Exact manifest has not passed its recorded review');
if(args.includes('--apply')&&review.allow_apply===false)throw Error('Review fixture forbids publication');
const manifest=JSON.parse(raw) as Row;
const stateRoot=resolve(option('--state-dir')??join(homedir(),'.codex/a5-content-releases'));
const state=join(stateRoot,hash);mkdirSync(state,{recursive:true,mode:0o700});
const receiptPath=join(state,'receipt.json'),beforePath=join(state,'before.json');
const configPath=join(state,'wrangler-content.json');
const config={name:'a5-content-release',account_id:CONTENT_TARGET.accountId,compatibility_date:'2026-12-14',d1_databases:[{binding:'DB',database_name:CONTENT_TARGET.databaseName,database_id:CONTENT_TARGET.databaseId,remote:true}]};
if(!existsSync(configPath))writeFileSync(configPath,JSON.stringify(config),{flag:'wx',mode:0o600});
if(JSON.stringify(JSON.parse(readFileSync(configPath,'utf8')))!==JSON.stringify(config))throw Error('Content destination configuration differs from approved A5 target');
const {getPlatformProxy}=await import('wrangler');
const proxy=await getPlatformProxy<{DB:D1Database}>({configPath,remoteBindings:true,persist:false,envFiles:[]});
const db=proxy.env.DB;
try{
 const ledger=await db.prepare('SELECT * FROM _content_releases WHERE manifest_sha256=?').bind(hash).first<Row>();
 if(args.includes('--reconcile')){
  if(!existsSync(receiptPath)||!existsSync(beforePath))throw Error('Private receipt/before image required for reconciliation');
  const receipt=JSON.parse(readFileSync(receiptPath,'utf8')) as Row;
  if(receipt.manifest_sha256!==hash||receipt.review_sha256!==reviewHash||receipt.database_id!==CONTENT_TARGET.databaseId)throw Error('Receipt identity mismatch');
  if(!ledger){console.log({result:'not_recorded_as_applied',writes:0,instruction:'Inspect the uncertain release before preparing another attempt.'});}
  else{
   if(ledger.review_sha256!==reviewHash||ledger.database_id!==CONTENT_TARGET.databaseId||ledger.applied_at!==receipt.stamp)throw Error('Durable release receipt differs');
   const before=JSON.parse(readFileSync(beforePath,'utf8')) as Baseline;
   const plan=planContentRelease(manifest,before,hash,reviewHash,String(receipt.stamp));
   const actual=await readContentBaseline(db);verifyContentReadback(plan,actual);
   writeFileSync(join(state,'readback.json'),JSON.stringify(actual),{mode:0o600});
   receipt.status='verified';receipt.verified_at=utc(new Date().toISOString());
   writeFileSync(receiptPath+'.tmp',JSON.stringify(receipt,null,2),{mode:0o600});renameSync(receiptPath+'.tmp',receiptPath);
   console.log({result:'reconciled',pages:plan.pageIds.length,writes:0});
  }
 }else if(ledger){console.log({result:'already_applied',sha256:hash,writes:0});}
 else{
  const before=await readContentBaseline(db),stamp=utc(new Date().toISOString());
  const plan=planContentRelease(manifest,before,hash,reviewHash,stamp);
  console.log({preflight:'passed',pages:plan.pageIds.length,sha256:hash,destination:CONTENT_TARGET.databaseName,mode:args.includes('--apply')?'apply':'dry-run'});
  if(args.includes('--apply')){
   if(existsSync(receiptPath)||existsSync(beforePath))throw Error('Prior private receipt exists; use --reconcile before another write');
   writeFileSync(beforePath,JSON.stringify(before),{flag:'wx',mode:0o600});
   const receipt:Row={manifest_sha256:hash,review_sha256:reviewHash,database_id:CONTENT_TARGET.databaseId,stamp,status:'intent',pages:plan.pageIds};
   writeFileSync(receiptPath,JSON.stringify(receipt,null,2),{flag:'wx',mode:0o600});
   const save=()=>{writeFileSync(receiptPath+'.tmp',JSON.stringify(receipt,null,2),{mode:0o600});renameSync(receiptPath+'.tmp',receiptPath);};
   try{
    // One native D1 batch: ledger, exact baseline assertions, inserts/updates,
    // provenance and relationships commit together, or all roll back.
    const result=await db.batch(plan.commands.map(c=>db.prepare(c.sql).bind(...c.params)));
    if(result.some(r=>!r.success))throw Error('D1 transaction reported failure');
    receipt.status='committed_pending_readback';save();
    const actual=await readContentBaseline(db);verifyContentReadback(plan,actual);
    writeFileSync(join(state,'readback.json'),JSON.stringify(actual),{flag:'wx',mode:0o600});
    receipt.status='verified';receipt.verified_at=utc(new Date().toISOString());save();
    console.log({result:'published_and_readback_verified',pages:plan.pageIds.length,sha256:hash});
   }catch(error){receipt.status='uncertain_requires_reconciliation';save();throw error;}
  }
 }
}finally{await proxy.dispose();}
