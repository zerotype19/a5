import { createHash } from 'node:crypto';
import { TABLE_COLUMNS } from '../../src/lib/db/d1-schema.ts';
import type { D1Database, D1Value } from '../../src/lib/db/types.ts';
import { validateForPublication } from '../../src/lib/authority/validate.ts';
import { isValidSourceUrl } from '../../src/lib/authority/slugs.ts';
import { buildContentPathFromRecord } from '../../src/lib/authority/urls.ts';
import type { ContentPageRecord, SourceRecord } from '../../src/lib/authority/types.ts';

export const CONTENT_TARGET = { accountId: '315111a87fcb293ac0efd819b6e59147', databaseId: '2701092e-189c-4a2e-a9ed-91fbf3174b6a', databaseName: 'a5-home-services' };
export const CONTENT_TABLES = ['content_pages','sources','content_sources','content_relationships','problems','problem_services'] as const;
export type ContentTable = typeof CONTENT_TABLES[number];
export type Row = Record<string, unknown>;
export type Baseline = Record<ContentTable, Row[]>;
export type Command = { sql: string; params: D1Value[] };
export type ReleasePlan = { commands: Command[]; after: {table: ContentTable; row: Row}[]; pageIds: string[]; hash: string; stamp: string };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hashPattern = /^[0-9a-f]{64}$/;
const quote = (s:string) => '"'+s+'"';
export function canonical(value:unknown):string { if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Row)[k])).join(',')+'}';return JSON.stringify(value); }
export function sha256(value:string):string{return createHash('sha256').update(value).digest('hex');}
export function utc(value:unknown):string { if(typeof value!=='string')throw Error('Timestamp required');const match=value.match(/T\d\d:\d\d:\d\d(?:\.(\d{1,6}))?(?:Z|[+-]\d\d:\d\d)$/);if(!match||!Number.isFinite(Date.parse(value)))throw Error('Timezone-aware timestamp required');return new Date(value).toISOString().slice(0,19)+'.'+(match[1]??'').padEnd(6,'0')+'Z'; }
function rows(value:unknown,label:string):Row[]{if(value===undefined)return [];if(!Array.isArray(value)||value.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Invalid '+label);return value as Row[];}
function encode(table:ContentTable,key:string,value:unknown):D1Value { const type=TABLE_COLUMNS[table]?.[key];if(!type)throw Error('Unknown content column');if(value===null)return null;if(type==='boolean'){if(typeof value!=='boolean'&&value!==0&&value!==1)throw Error('Invalid boolean');return value?1:0;}if(type==='jsonb'||type==='json')return typeof value==='string'?value:canonical(value);if(type==='timestamp with time zone')return utc(value);if(typeof value==='string'||typeof value==='number')return value;throw Error('Invalid content scalar'); }
function typed(table:ContentTable,row:Row):Row { const result={...row};for(const[key,type]of Object.entries(TABLE_COLUMNS[table])){if(type==='boolean'&&result[key]!==null&&result[key]!==undefined)result[key]=Boolean(result[key]);if((type==='jsonb'||type==='json')&&typeof result[key]==='string')result[key]=JSON.parse(result[key] as string);}return result; }
function inserted(table:ContentTable,row:Row):Command {const keys=Object.keys(row);return {sql:`INSERT INTO ${quote(table)} (${keys.map(quote).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`,params:keys.map(k=>encode(table,k,row[k]))};}
function rowKey(table:ContentTable,row:Row):string {return canonical(table==='content_sources'?[row.content_page_id,row.source_id,row.relationship_type]:table==='content_relationships'?[row.from_page_id,row.to_page_id,row.relationship_type]:table==='problem_services'?[row.problem_id,row.service_id]:[row.id]);}

export function planContentRelease(manifest:Row, baseline:Baseline, hash:string, reviewHash:string, stamp:string):ReleasePlan {
 if(!hashPattern.test(hash)||!hashPattern.test(reviewHash))throw Error('Invalid review/manifest digest');stamp=utc(stamp);
 const allowed=new Set(['expected','updates','inserts','pages','patches','sources','sourceLinks','relationships','problems','problemServices','problem_services']);
 if(Object.keys(manifest).some(k=>!allowed.has(k)))throw Error('Unknown manifest field');
 if(manifest.pages&&manifest.inserts)throw Error('Use pages or inserts, not both');
 const expected=new Map(rows(manifest.expected,'expected').map(r=>[r.id,r.updated_at]));
 const existing=baseline.content_pages.map(r=>typed('content_pages',r));
 const changes: {old:Row;next:Row}[]=[];
 const updateRows=[...rows(manifest.updates,'updates'),...rows(manifest.patches,'patches')];
 const seen=new Set<string>();
 for(const update of updateRows){
  if(typeof update.id!=='string'||!uuid.test(update.id)||seen.has(update.id))throw Error('Invalid/duplicate update ID');seen.add(update.id);
  const old=existing.find(p=>p.id===update.id);if(!old)throw Error('Update target missing');
  const revision=expected.get(update.id)??update.expected_updated_at??update.updated_at;
  if(utc(revision)!==utc(old.updated_at))throw Error('Concurrent page revision');
  const fields=update.fields?{...update.fields as Row}:{...update};
  for(const key of ['id','expected_updated_at','updated_at','created_at'])delete fields[key];
  for(const key of ['slug','page_type','primary_service_id','primary_location_id','primary_problem_id'])if(fields[key]!==undefined&&fields[key]!==old[key])throw Error('URL identity changes require a separate redirect release');
  for(const key of Object.keys(fields))encode('content_pages',key,fields[key]);
  changes.push({old,next:{...old,...fields,updated_at:stamp}});
 }
 const inserts=rows(manifest.inserts??manifest.pages,'inserts').map<Row>(p=>({...p,created_at:stamp,updated_at:stamp,published_at:p.published_at?utc(p.published_at):stamp}));
 for(const p of inserts){if(typeof p.id!=='string'||!uuid.test(p.id)||seen.has(p.id)||existing.some(x=>x.id===p.id))throw Error('Insert ID collision');seen.add(p.id);if(Object.keys(TABLE_COLUMNS.content_pages).some(k=>!(k in p)))throw Error('New page must provide the complete authored record');}
 if(!seen.size)throw Error('No page changes');
 const afterPages:Row[]=[...changes.map(c=>c.next),...inserts];
 const allPages=[...existing.filter(p=>!seen.has(p.id as string)),...afterPages];
 const sourceRows=rows(manifest.sources,'sources').map<Row>(s=>({...s,created_at:s.created_at??stamp}));
 for(const s of sourceRows)if(typeof s.url!=='string'||!isValidSourceUrl(s.url))throw Error('Invalid source URL');
 const allSources=[...baseline.sources,...sourceRows];
 const knownPaths=new Set(['/', '/services','/home-services','/guides','/cost-guides','/compare','/projects','/request-service','/how-it-works','/about','/privacy','/terms','/vendors/join',...allPages.filter(p=>p.status==='PUBLISHED').map(p=>buildContentPathFromRecord(p as unknown as ContentPageRecord)).filter((p):p is string=>!!p)]);
 const sourceLinks=[...baseline.content_sources,...rows(manifest.sourceLinks,'sourceLinks')];
 const problemRows=rows(manifest.problems,'problems').map<Row>(p=>({...p,created_at:p.created_at??stamp}));
 const problemServices=[...baseline.problem_services,...rows(manifest.problemServices??manifest.problem_services,'problemServices')];
 const internalPageIds=new Set<string>();
 for(const p of afterPages){
  if(p.status!=='PUBLISHED'||!Array.isArray(p.sections))throw Error('Release pages must be published with sections');
  const sources=allSources.filter(s=>sourceLinks.some(l=>l.content_page_id===p.id&&l.source_id===s.id)) as unknown as SourceRecord[];
  const validation=validateForPublication({page:p as unknown as ContentPageRecord,sources,relatedServiceIds:problemServices.filter(s=>s.problem_id===p.primary_problem_id).map(s=>String(s.service_id)),otherSlugsForType:allPages.filter(o=>o.id!==p.id&&o.page_type===p.page_type).map(o=>String(o.slug))});
  if(!validation.valid)throw Error('Publication validation: '+validation.issues.map(i=>i.code).join(','));
  for(const section of p.sections as Row[]){if(section.type==='COST_ESTIMATES')for(const item of rows(section.rows,'cost rows'))if(!sources.some(s=>s.id===item.source_id))throw Error('Cost estimate source is not attached');
   if(section.type==='RICH_TEXT'){const links=[...rows(section.links,'links'),...rows(section.items,'rich text items').flatMap(i=>rows(i.links,'item links'))];for(const link of links){if(typeof link.href!=='string'||!link.href.startsWith('/')||link.href.startsWith('//')||!knownPaths.has(link.href.split(/[?#]/)[0]))throw Error('Unknown/unsafe internal content link');const path=link.href.split(/[?#]/)[0];for(const target of allPages)if(target.status==='PUBLISHED'&&buildContentPathFromRecord(target as unknown as ContentPageRecord)===path)internalPageIds.add(String(target.id));}}
  }
 }
 const relationships=rows(manifest.relationships,'relationships');
 for(const rel of relationships)for(const id of [rel.from_page_id,rel.to_page_id])if(!allPages.some(p=>p.id===id&&p.status==='PUBLISHED'))throw Error('Relationship endpoint is not published');
 for(const link of rows(manifest.sourceLinks,'sourceLinks'))if(!allPages.some(p=>p.id===link.content_page_id&&p.status==='PUBLISHED')||!allSources.some(s=>s.id===link.source_id))throw Error('Source link endpoint missing');
 const commands:Command[]=[{sql:'INSERT INTO _content_releases(manifest_sha256,review_sha256,database_id,applied_at,page_ids) VALUES(?,?,?,?,?)',params:[hash,reviewHash,CONTENT_TARGET.databaseId,stamp,canonical([...seen].sort())]}];
 const guards:string[]=[];const guarded=new Set<string>();
 const guard=(table:ContentTable,row:Row)=>{const key=table+':'+rowKey(table,row);if(guarded.has(key))return;guarded.add(key);const id='content:'+hash+':'+guards.length;guards.push(id);const keys=Object.keys(row);commands.push({sql:`INSERT INTO _transaction_guards(id,success) VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM ${quote(table)} WHERE ${keys.map(k=>quote(k)+' IS ?').join(' AND ')}) THEN 1 ELSE 0 END)`,params:[id,...keys.map(k=>encode(table,k,row[k]))]});};
 // Compare raw JSON text from the read baseline, not a reserialized representation.
 const rawGuard=(table:ContentTable,row:Row)=>{const raw=baseline[table].find(r=>rowKey(table,r)===rowKey(table,row));if(raw)guard(table,raw);};
 for(const c of changes)rawGuard('content_pages',c.old);
 // Publication validation depends on these links as well as the linked rows.
 // Guard both inside the same batch so concurrent removals cannot invalidate it.
 for(const link of sourceLinks.filter(l=>seen.has(String(l.content_page_id)))){rawGuard('content_sources',link);const s=baseline.sources.find(s=>s.id===link.source_id);if(s)guard('sources',s);}
 for(const id of internalPageIds){const p=baseline.content_pages.find(p=>p.id===id);if(p)guard('content_pages',p);}
 for(const page of afterPages.filter(p=>p.page_type==='PROBLEM')){const problem=baseline.problems.find(p=>p.id===page.primary_problem_id);if(problem)guard('problems',problem);for(const link of baseline.problem_services.filter(l=>l.problem_id===page.primary_problem_id))guard('problem_services',link);}
 for(const rel of relationships)for(const id of [rel.from_page_id,rel.to_page_id]){const p=baseline.content_pages.find(p=>p.id===id);if(p)guard('content_pages',p);}
 const after:ReleasePlan['after']=[];
 const addRows=(table:ContentTable,list:Row[])=>{const localKeys=new Set<string>();for(const row of list){const key=rowKey(table,row);if(localKeys.has(key))throw Error('Duplicate manifest row');localKeys.add(key);const old=baseline[table].find(r=>rowKey(table,r)===key);if(old){const compare={...row};if(table==='sources'||table==='problems')delete compare.created_at;for(const[k,v]of Object.entries(compare))if(canonical(encode(table,k,typed(table,old)[k]))!==canonical(encode(table,k,v)))throw Error('Existing referenced row differs from manifest');guard(table,old);after.push({table,row:typed(table,old)});continue;}commands.push(inserted(table,row));after.push({table,row});}};
 addRows('problems',problemRows);addRows('problem_services',rows(manifest.problemServices??manifest.problem_services,'problemServices'));addRows('sources',sourceRows);addRows('content_pages',inserts);
 for(const change of changes){const fields={...change.next};delete fields.id;delete fields.created_at;const keys=Object.keys(fields);commands.push({sql:`UPDATE content_pages SET ${keys.map(k=>quote(k)+'=?').join(',')} WHERE id=?`,params:[...keys.map(k=>encode('content_pages',k,fields[k])),String(change.old.id)]});after.push({table:'content_pages',row:change.next});}
 addRows('content_sources',rows(manifest.sourceLinks,'sourceLinks'));addRows('content_relationships',relationships);
 for(const id of guards)commands.push({sql:'DELETE FROM _transaction_guards WHERE id=?',params:[id]});
 if(commands.some(c=>c.params.length>100||c.sql.length>95000))throw Error('D1 statement limit exceeded');
 return {commands,after,pageIds:[...seen].sort(),hash,stamp};
}

export async function readContentBaseline(db:D1Database):Promise<Baseline>{const result={} as Baseline;for(const table of CONTENT_TABLES)result[table]=(await db.prepare('SELECT * FROM '+quote(table)).all<Row>()).results;return result;}
export function verifyContentReadback(plan:ReleasePlan,actual:Baseline):void {for(const expected of plan.after){const row=actual[expected.table].find(r=>rowKey(expected.table,r)===rowKey(expected.table,expected.row));if(!row)throw Error('Readback row missing');const decoded=typed(expected.table,row);for(const[k,v]of Object.entries(expected.row)){const intended=typed(expected.table,{[k]:v})[k];if(TABLE_COLUMNS[expected.table][k]==='timestamp with time zone'&&intended!==null){if(utc(decoded[k])!==utc(intended))throw Error('Readback timestamp mismatch');}else if(canonical(decoded[k])!==canonical(intended))throw Error('Readback mismatch in '+expected.table+'.'+k);}}}
