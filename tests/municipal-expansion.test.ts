import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildMunicipalPlan} from '../content/municipal-expansion/plan.ts';
import {MUNICIPALITIES} from '../config/locations.ts';
import {COUNTIES} from '../config/counties.ts';
import {parseVendorCandidateCsv} from '../src/lib/admin/vendor-import.ts';
import {readAllRows} from '../src/lib/admin/read-all.ts';
import {buildLeadWorkQueue,buildVendorWorkQueue,type QueueLead,type QueueAssignment} from '../src/lib/admin/work-queue.ts';
import {isSitemapEligible} from '../src/lib/authority/validate.ts';
import type {SourceRecord} from '../src/lib/authority/types.ts';
const sources=COUNTIES.map(c=>({id:c.id,url:c.sourceUrl})) as SourceRecord[];
test('municipal profiles cover each exact municipality without service permutations or indexing',()=>{
 const plan=buildMunicipalPlan({content_pages:[],sources});assert.equal(plan.pages.length,226);assert.equal(new Set(plan.pages.map(p=>p.slug)).size,226);
 for(const page of plan.pages){assert.equal(page.page_type,'LOCATION');assert.equal(page.indexable,false);assert.equal(isSitemapEligible({...page,status:'PUBLISHED'}),false);assert.ok(MUNICIPALITIES.some(l=>l.id===page.primary_location_id));assert.ok(plan.sourceLinks.some(l=>l.content_page_id===page.id));assert.ok(!/[\p{Extended_Pictographic}\ufe0f]/u.test(JSON.stringify(page)));}
 const rerun=buildMunicipalPlan({content_pages:plan.pages,sources});assert.equal(rerun.pages.length,0);
});
test('reviewed import uses resolvable IDs and no placeholder recipients',()=>{const csv=readFileSync('docs/municipal-expansion/VENDOR-IMPORT.csv','utf8');const parsed=parseVendorCandidateCsv(csv);assert.equal(parsed.fileError,null);assert.deepEqual(parsed.rejected,[]);assert.equal(parsed.rows.length,23);for(const v of parsed.rows){assert.ok(v.locationIds.length);assert.ok(!/example\.com|mysite\.com|name@email\.com/.test(v.email));assert.ok(v.discoveryNotes.includes('A5 availability unconfirmed'));}});
test('admin pagination retains records beyond the API row limit and surfaces later errors',async()=>{const rows=Array.from({length:1251},(_,id)=>({id}));const result=await readAllRows(async(from,to)=>({data:rows.slice(from,to+1),error:null}),'test');assert.equal(result.length,1251);assert.equal(result[1250].id,1250);await assert.rejects(readAllRows(async(from,to)=>from?{data:null,error:{code:'failure'}}:{data:rows.slice(from,to+1),error:null},'test'),/test:failure/);});
const now='2026-10-08T00:00:00Z';
const lead=(id:string,status:QueueLead['status'],follow_up_at?:string):QueueLead=>({id,status,created_at:'2026-10-01T00:00:00Z',follow_up_at});
const assigned=(id:string,notice:string|null):QueueAssignment=>({id:`a-${id}`,lead_id:id,status:'ASSIGNED',assigned_at:'2026-10-07T00:00:00Z',notification_status:notice,notification_sent_at:'2026-10-07T00:00:00Z'});
test('work queue prioritizes review and assignment; closed leads never return',()=>{const rows=buildLeadWorkQueue([lead('new','NEW'),lead('failed','ASSIGNED'),lead('due','CONTACTED','2026-10-07T00:00:00Z'),lead('closed','WON'),lead('qualified','QUALIFIED')],[assigned('failed','FAILED')],[],now);assert.deepEqual(rows.slice(0,2).map(r=>r.id),['new','qualified']);assert.equal(rows[2].id,'failed');assert.ok(!rows.some(r=>r.id==='closed'));assert.equal(rows.find(r=>r.id==='qualified')?.action,'Assign a vendor');});
test('fresh emails stay in the waiting group while inactive vendor links need review',()=>{
 const sent='2026-10-07T23:00:00Z';
 const rows=buildLeadWorkQueue([lead('expired','ASSIGNED'),lead('waiting','ASSIGNED'),lead('future','ESTIMATE','2026-11-01T00:00:00Z')],
  ['expired','waiting'].map(id=>({...assigned(id,'SENT'),notification_sent_at:sent})),
  [{assignment_id:'a-expired',expires_at:now,revoked_at:null},{assignment_id:'a-waiting',expires_at:'2026-10-09T00:00:00Z',revoked_at:null}],now);
 assert.equal(rows.find(r=>r.id==='expired')?.action,'Review inactive vendor link');
 assert.equal(rows.find(r=>r.id==='waiting')?.action,'Forwarded to vendor');
 assert.equal(rows.find(r=>r.id==='future')?.action,'Scheduled follow-up');
});
test('free lead sourcing queues missing or invalid emails, not vendor confirmation',()=>{
 const rows=buildVendorWorkQueue([
  {id:'a',businessName:'Discovered',status:'DISCOVERED',email:'business@test.com',phone:null},
  {id:'b',businessName:'Missing contact',status:'ACTIVE',email:null,phone:null},
  {id:'inactive',businessName:'Inactive without email',status:'INACTIVE',email:null,phone:null},
  {id:'c',businessName:'Paused',status:'PAUSED',email:null,phone:null},
  {id:'d',businessName:'Bad email',status:'APPROVED',email:'broken',phone:null},
  {id:'e',businessName:'Public contact',status:'ACTIVE',email:'public@example.test',phone:null,discoveryNotes:'Contact confirmation pending.'}
 ]);
 assert.deepEqual(rows.map(r=>r.id).sort(),['vendor-b','vendor-d','vendor-inactive']);
 assert.equal(rows.find(r=>r.id==='vendor-b')?.action,'Find business email');
 assert.equal(rows.find(r=>r.id==='vendor-d')?.action,'Correct email address');
});

test('queue shows the newest update first within the same priority',()=>{const rows=buildLeadWorkQueue([{...lead('older','NEW'),updated_at:'2026-10-07T00:00:00Z'},{...lead('latest','QUALIFIED'),updated_at:'2026-10-08T00:00:00Z'}],[],[],now);assert.equal(rows[0].id,'latest');});
