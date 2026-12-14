import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {planContentRelease,verifyContentReadback,type Baseline,type Row,type ReleasePlan} from '../../scripts/migration/content-release.ts';
const id='00000000-0000-4000-8000-000000000001';
const stamp='2026-12-14T12:00:00.123456Z';
const next='2026-12-14T13:00:00.000000Z';
const hash='a'.repeat(64),review='b'.repeat(64);
function baseline():Baseline{return {content_pages:[{id,slug:'fixture-guide',page_type:'GUIDE',title:'Existing guide',meta_title:null,meta_description:null,h1:'Existing guide',primary_service_id:null,primary_location_id:null,primary_problem_id:null,primary_question:null,direct_answer:null,sections:'[]',status:'PUBLISHED',indexable:1,ai_assisted:0,created_by:null,reviewed_by:'Fixture reviewer',created_at:stamp,updated_at:stamp,reviewed_at:stamp,published_at:stamp,last_reviewed_at:stamp,cost_methodology:null,cost_geography:null,public_project_approved:0}],sources:[],content_sources:[],content_relationships:[],problems:[],problem_services:[]};}
function manifest():Row{return {expected:[{id,updated_at:stamp}],updates:[{id,fields:{title:'Updated guide',h1:'Updated guide',sections:[{type:'RICH_TEXT',paragraphs:['Helpful fixture content.']}]}}],sources:[],sourceLinks:[],relationships:[]};}
const runner=String.raw`
import sqlite3,json,sys,pathlib
v=json.load(sys.stdin);c=sqlite3.connect(':memory:');c.row_factory=sqlite3.Row
for p in ['0001_initial.sql','0002_operational_guards.sql','0003_content_releases.sql']:c.executescript(pathlib.Path('migrations/d1',p).read_text())
for service in {r['service_id'] for r in v['before']['problem_services']}:c.execute('INSERT INTO services(id,name,slug) VALUES(?,?,?)',(service,service,service))
c.execute('PRAGMA defer_foreign_keys=ON')
for table,rows in v['before'].items():
 for row in rows:
  keys=list(row);c.execute('INSERT INTO '+table+'('+','.join(keys)+') VALUES('+','.join('?' for _ in keys)+')',[row[k] for k in keys])
c.commit()
if v.get('concurrent'):
 c.execute("UPDATE content_pages SET title='Concurrent edit without timestamp change'");c.commit()
if v.get('remove_source_link'):
 c.execute('DELETE FROM content_sources');c.commit()
if v.get('unpublish_linked_page'):
 c.execute("UPDATE content_pages SET status='DRAFT',indexable=0 WHERE id=?",(v['unpublish_linked_page'],));c.commit()
if v.get('remove_problem_service'):
 c.execute('DELETE FROM problem_services');c.commit()
failed=False
for repeat in range(v.get('repeat',1)):
 try:
  with c:
   for cmd in v['commands']:c.execute(cmd['sql'],cmd['params'])
 except sqlite3.IntegrityError:failed=True
out={t:[dict(r) for r in c.execute('SELECT * FROM '+t)]for t in v['before']}
print(json.dumps({'failed':failed,'after':out,'receipts':c.execute('SELECT count(*) FROM _content_releases').fetchone()[0],'guards':c.execute('SELECT count(*) FROM _transaction_guards').fetchone()[0]}));c.close()
`;
function execute(plan:ReleasePlan,before:Baseline,extra:Row={}){const p=spawnSync('python3',['-c',runner],{input:JSON.stringify({before,commands:plan.commands,...extra}),encoding:'utf8'});assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout) as {failed:boolean;after:Baseline;receipts:number;guards:number};}

test('D1 editorial release commits all changes and verifies complete readback',()=>{const before=baseline(),plan=planContentRelease(manifest(),before,hash,review,next),r=execute(plan,before);assert.equal(r.failed,false);assert.equal(r.receipts,1);assert.equal(r.guards,0);verifyContentReadback(plan,r.after);assert.equal(r.after.content_pages[0].title,'Updated guide');assert.equal(r.after.content_pages[0].last_reviewed_at,stamp);});
test('any exact-baseline change rolls back the durable receipt and every write',()=>{const before=baseline(),plan=planContentRelease(manifest(),before,hash,review,next),r=execute(plan,before,{concurrent:true});assert.equal(r.failed,true);assert.equal(r.receipts,0);assert.equal(r.guards,0);assert.equal(r.after.content_pages[0].updated_at,stamp);assert.match(String(r.after.content_pages[0].title),/Concurrent/);});
test('replaying the same reviewed manifest cannot write twice',()=>{const before=baseline(),plan=planContentRelease(manifest(),before,hash,review,next),r=execute(plan,before,{repeat:2});assert.equal(r.failed,true);assert.equal(r.receipts,1);verifyContentReadback(plan,r.after);});
test('stale revision, URL changes and missing cost provenance are rejected',()=>{assert.throws(()=>planContentRelease({...manifest(),expected:[{id,updated_at:next}]},baseline(),hash,review,next),/Concurrent/);assert.throws(()=>planContentRelease({updates:[{id,expected_updated_at:stamp,fields:{slug:'new-url'}}]},baseline(),hash,review,next),/URL identity/);const b=baseline();b.content_pages[0].page_type='COST_GUIDE';assert.throws(()=>planContentRelease(manifest(),b,hash,review,next),/cost_methodology_required/);});
test('source and link additions publish in the same transaction as a page update',()=>{const before=baseline(),sourceId='00000000-0000-4000-8000-000000000002';const m={...manifest(),sources:[{id:sourceId,title:'Fixture reference',url:'https://example.invalid/reference',publisher:null,source_type:'OTHER',retrieved_at:stamp,reviewed_at:stamp}],sourceLinks:[{content_page_id:id,source_id:sourceId,relationship_type:'SUPPORTS'}]};const plan=planContentRelease(m,before,hash,review,next);const r=execute(plan,before);verifyContentReadback(plan,r.after);assert.equal(r.after.sources.length,1);assert.equal(r.after.content_sources.length,1);});

test('removing an existing cost provenance edge aborts the entire release',()=>{
 const before=baseline(),sourceId='00000000-0000-4000-8000-000000000003';
 before.content_pages[0].page_type='COST_GUIDE';before.content_pages[0].cost_methodology='Fixture source-based estimate';
 before.sources.push({id:sourceId,title:'Existing source',url:'https://example.invalid/cost',publisher:null,source_type:'OTHER',retrieved_at:stamp,reviewed_at:stamp,created_at:stamp});
 before.content_sources.push({content_page_id:id,source_id:sourceId,relationship_type:'COST_INPUT'});
 const plan=planContentRelease(manifest(),before,hash,review,next);
 const unchanged=execute(plan,before);assert.equal(unchanged.failed,false);verifyContentReadback(plan,unchanged.after);
 const result=execute(plan,before,{remove_source_link:true});
 assert.equal(result.failed,true);assert.equal(result.receipts,0);assert.equal(result.guards,0);
 assert.equal(result.after.content_pages[0].title,'Existing guide');assert.equal(result.after.content_pages[0].updated_at,stamp);
 assert.equal(result.after.sources.length,1);assert.equal(result.after.content_sources.length,0);
});
test('unpublishing a RICH_TEXT target aborts the entire release',()=>{
 const before=baseline(),targetId='00000000-0000-4000-8000-000000000004';
 before.content_pages.push({...before.content_pages[0],id:targetId,slug:'linked-guide',title:'Linked guide'});
 const m={...manifest(),updates:[{id,fields:{title:'Updated guide',sections:[{type:'RICH_TEXT',paragraphs:['Fixture text'],items:[{title:'More help',body:'Fixture text',links:[{label:'Read more',href:'/guides/linked-guide#details'}]}]}]}}]};
 const plan=planContentRelease(m,before,hash,review,next);
 const unchanged=execute(plan,before);assert.equal(unchanged.failed,false);verifyContentReadback(plan,unchanged.after);
 const result=execute(plan,before,{unpublish_linked_page:targetId});
 assert.equal(result.failed,true);assert.equal(result.receipts,0);assert.equal(result.guards,0);
 assert.equal(result.after.content_pages.find(p=>p.id===id)?.title,'Existing guide');
 assert.equal(result.after.content_pages.find(p=>p.id===targetId)?.status,'DRAFT');
});
test('removing a PROBLEM service mapping aborts the entire release',()=>{
 const before=baseline();Object.assign(before.content_pages[0],{page_type:'PROBLEM',primary_service_id:'handyman',primary_problem_id:'fixture-problem'});
 before.problems.push({id:'fixture-problem',slug:'fixture-problem',name:'Fixture problem',description:'Fixture description',created_at:stamp});
 before.problem_services.push({problem_id:'fixture-problem',service_id:'handyman'});
 const plan=planContentRelease(manifest(),before,hash,review,next);
 const unchanged=execute(plan,before);assert.equal(unchanged.failed,false);verifyContentReadback(plan,unchanged.after);
 const result=execute(plan,before,{remove_problem_service:true});
 assert.equal(result.failed,true);assert.equal(result.receipts,0);assert.equal(result.guards,0);
 assert.equal(result.after.content_pages[0].title,'Existing guide');assert.equal(result.after.problem_services.length,0);
});
