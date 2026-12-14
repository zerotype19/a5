import type {D1Database} from '../types.ts';
import {type Args,activeActor,atomic,check,fail,id,isEmail,isUuid,nullable,ok,one,sql,stamp,text} from './common.ts';
function canonical(value:unknown):string {
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 if(value&&typeof value==='object')return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical((value as Record<string,unknown>)[k])}`).join(',')}}`;
 return JSON.stringify(value);
}
export async function signup(db:D1Database,a:Args) {
 const p=a.p_payload as Record<string,unknown>;
 if(!isUuid(a.p_submission_key)||a.p_consent_version!=='2026-10-08'||!p||typeof p!=='object'||Array.isArray(p)||Buffer.byteLength(JSON.stringify(p))>30000)fail('invalid_input');
 for(const key of ['businessName','contactName','email','phone','website','notes'])if(typeof p[key]!=='string')fail('invalid_input');
 const email=text(p.email);
 if(!text(p.businessName).trim()||text(p.businessName).trim().length>160||!text(p.contactName).trim()||text(p.contactName).trim().length>160||!isEmail(email)||email!==email.toLowerCase().trim()||email.length>200||text(p.phone).length>32||text(p.website).length>300||text(p.notes).length>2000||p.consent!==true||!Array.isArray(p.serviceIds)||!Array.isArray(p.locationIds))fail('invalid_input');
 const payload=canonical(p),key=a.p_submission_key,now=stamp(),services=JSON.stringify(p.serviceIds),locations=JSON.stringify(p.locationIds);
 const existing=await one(db,sql('SELECT payload FROM vendor_signups WHERE submission_key=?',key));
 if(existing)return canonical(JSON.parse(String(existing.payload)))===payload?ok():(fail('key_conflict'));
 const checks=[check('invalid_coverage','json_array_length(?) BETWEEN 1 AND (SELECT count(*) FROM services) AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM services s WHERE s.id=j.value))',services,services),check('invalid_coverage','json_array_length(?) BETWEEN 1 AND (SELECT count(*) FROM locations) AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM locations l WHERE l.id=j.value))',locations,locations),check('rate_limited',"(SELECT count(*) FROM vendor_signups WHERE json_extract(payload,'$.email')=? AND julianday(created_at)>julianday('now','-24 hours'))<3",email)];
 try{await atomic(db,checks,[sql("INSERT INTO vendor_signups(id,submission_key,payload,consent_version,consented_at,status,created_at) VALUES(?,?,?,?,?,'PENDING',?)",id(),key,payload,a.p_consent_version,now,now)]);}catch(error){const prior=await one(db,sql('SELECT payload FROM vendor_signups WHERE submission_key=?',key));if(prior)return canonical(JSON.parse(String(prior.payload)))===payload?ok():(fail('key_conflict'));throw error;}
 return ok();
}
export async function reviewSignup(db:D1Database,a:Args) {
 const action=text(a.p_action),signupId=a.p_signup_id,actor=a.p_actor_user_id,now=stamp();
 if(!['create','link','dismiss'].includes(action)||text(a.p_note).length>1000)fail('invalid_input');
 const found=await one(db,sql('SELECT payload,status,vendor_id FROM vendor_signups WHERE id=?',signupId));
 if(!found)fail('not_found');if(found.status!=='PENDING')return [{ok:false,error_code:'already_reviewed',vendor_id:found.vendor_id}];
 const p=JSON.parse(String(found.payload)) as Record<string,unknown>;
 const vendor=action==='create'?id():action==='link'?a.p_vendor_id:null;
 const checks=[activeActor(actor),check('already_reviewed',"EXISTS(SELECT 1 FROM vendor_signups WHERE id=? AND status='PENDING' AND payload=?)",signupId,found.payload)];
 const writes=[];
 if(action==='link')checks.push(check('vendor_not_found','EXISTS(SELECT 1 FROM vendors WHERE id=?)',vendor));
 if(action==='create') {
  checks.push(check('possible_duplicate',"NOT EXISTS(SELECT 1 FROM vendors WHERE lower(trim(business_name))=lower(?) OR lower(trim(email))=?)",p.businessName,p.email));
  writes.push(sql("INSERT INTO vendors(id,business_name,contact_name,email,phone,website,source,discovery_notes,status,accepting_leads,insurance_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,'Vendor self-signup',?,'DISCOVERED',0,0,?,?)",vendor,p.businessName,p.contactName,p.email,nullable(p.phone),nullable(p.website),nullable(p.notes),now,now),sql('INSERT INTO vendor_services(vendor_id,service_id) SELECT ?,value FROM json_each(?) GROUP BY value',vendor,JSON.stringify(p.serviceIds)),sql('INSERT INTO vendor_locations(vendor_id,location_id) SELECT ?,value FROM json_each(?) GROUP BY value',vendor,JSON.stringify(p.locationIds)));
 }
 writes.push(sql('UPDATE vendor_signups SET status=?,vendor_id=?,reviewed_by=?,reviewed_at=?,review_note=? WHERE id=?',action==='create'?'CREATED':action==='link'?'LINKED':'DISMISSED',vendor,actor,now,nullable(a.p_note),signupId));
 await atomic(db,checks,writes);return ok({vendor_id:vendor});
}
