import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {validateForPublication} from '../src/lib/authority/validate.ts';
import {buildContentPathFromRecord} from '../src/lib/authority/urls.ts';
import {buildDiscoveryGroups} from '../src/lib/authority/discovery.ts';
import type {ContentPageRecord,SourceRecord} from '../src/lib/authority/types.ts';
const raw=readFileSync('content/search-content-dec9/publication.json','utf8');
const plan=JSON.parse(raw) as {pages:ContentPageRecord[];patches:Array<{id:string;expected_updated_at:string;fields:Partial<ContentPageRecord>}>;sources:SourceRecord[];sourceLinks:Array<{content_page_id:string;source_id:string}>;relationships:Array<{from_page_id:string;to_page_id:string}>};
const manifest=JSON.parse(readFileSync('docs/search-content-dec9/MANIFEST.json','utf8'));
assert.equal(createHash('sha256').update(raw).digest('hex'),manifest.sha256);
assert.equal(plan.pages.length,1);assert.equal(plan.patches.length,2);
const before=JSON.parse(readFileSync(process.argv[2]??'/tmp/a5-content-baseline-dec9.json','utf8')) as ContentPageRecord[];
for(const patch of plan.patches){const p=before.find(p=>p.id===patch.id);assert.ok(p);assert.equal(p.updated_at,patch.expected_updated_at);assert.notEqual(p.page_type,'COST_GUIDE');assert.ok(!('slug' in patch.fields));}
const all=[...before.map(p=>({...p,...plan.patches.find(x=>x.id===p.id)?.fields})),...plan.pages];
const paths=new Set(all.map(p=>buildContentPathFromRecord(p)));
const changed=all.filter(p=>plan.patches.some(x=>x.id===p.id)||plan.pages.some(x=>x.id===p.id));
for(const p of changed){
 const validation=validateForPublication({page:p,relatedServiceIds:p.primary_service_id?[p.primary_service_id]:[],sources:plan.sources,otherSlugsForType:all.filter(x=>x.id!==p.id&&x.page_type===p.page_type).map(x=>x.slug)});
 assert.equal(validation.valid,true,JSON.stringify(validation));
 for(const s of p.sections)if(s.type==='RICH_TEXT')for(const l of [...s.links??[],...(s.items??[]).flatMap(i=>i.links??[])])assert.ok(paths.has(l.href),'Unresolved link '+l.href);
 assert.ok(p.sections.some(s=>s.type==='CTA'&&s.primaryLabel==='Find a home pro'));
}
for(const r of plan.relationships){assert.ok(all.some(p=>p.id===r.from_page_id));assert.ok(all.some(p=>p.id===r.to_page_id));}
for(const l of plan.sourceLinks){assert.ok(all.some(p=>p.id===l.content_page_id));assert.ok(plan.sources.some(s=>s.id===l.source_id));}
const tree=all.find(p=>p.slug==='tree-services'&&p.page_type==='SERVICE')!;
assert.ok(buildDiscoveryGroups(tree,all).flatMap(g=>g.links).some(l=>l.path===buildContentPathFromRecord(plan.pages[0])));
assert.ok(tree.sections.some(s=>s.type==='RICH_TEXT'&&s.links?.some(l=>l.href===buildContentPathFromRecord(plan.pages[0]))));
console.log('Validated manifest, publication gates, unique routes, sources, relationships, contextual inbound link and service discovery.');
