import type {D1Database} from '../types.ts';
import {type Args,atomic,check,fail,id,isUuid,one,sql,stamp,text,nullable} from './common.ts';
export async function submitIntake(db:D1Database,name:string,a:Args) {
 const key=text(a.p_submission_key);if(!isUuid(key))fail('submission_key_required');
 if(name==='submit_network_request'&&a.p_network_consent_version!=='2026-10-08')fail('network_disclosure_required');
 const prior=await one(db,sql('SELECT id FROM leads WHERE submission_key=?',key));
 const result=(lead:string)=>[{lead_id:lead,public_reference:`A5-${lead.replaceAll('-','').slice(0,8).toUpperCase()}`}];
 if(prior){
  const lead=String(prior.id),reference=result(lead)[0].public_reference,now=stamp();
  if(name!=='submit_project_request')await atomic(db,[],acquisitionWrites(lead,reference,now,a));
  return result(lead);
 }
 const full=text(a.p_full_name).trim();if(!full)fail('invalid_full_name');
 if(a.p_phone==null||a.p_email==null)fail('invalid_contact');
 if(!['PHONE','TEXT','EMAIL','phone','text','email'].includes(text(a.p_preferred_contact)))fail('invalid_contact');
 if(!['SELECTED','NOT_SURE'].includes(text(a.p_service_selection_status)))fail('invalid_service_selection_status');
 if(a.p_service_selection_status==='SELECTED'&&!a.p_service_id)fail('selected_requires_service');
 if(a.p_service_selection_status==='NOT_SURE'&&a.p_service_id!=null)fail('not_sure_requires_null_service');
 if(!/^\d{5}$/.test(text(a.p_postal_code)))fail('invalid_postal_code');
 const description=text(a.p_project_description);if(description.trim().length<10||description.length>2000)fail('invalid_project_description');
 if(!text(a.p_urgency).trim())fail('invalid_urgency');
 let landing=nullable(a.p_first_landing_page);
 if(landing&&(landing.length>200||!/^\/$|^\/([a-z0-9]+(-[a-z0-9]+)*)(\/[a-z0-9]+(-[a-z0-9]+)*)*$/.test(landing)||/^\/(request-service|admin|api|opportunity)(\/|$)/.test(landing)))landing=null;
 const customer=id(),lead=id(),now=stamp(),reference=result(lead)[0].public_reference;
 const checks=a.p_service_id?[check('unknown_service','EXISTS(SELECT 1 FROM services WHERE id=?)',a.p_service_id)]:[];
 const writes=[sql('INSERT INTO customers(id,full_name,phone,email,preferred_contact_method,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',customer,full,text(a.p_phone).trim(),text(a.p_email).trim(),text(a.p_preferred_contact).toLowerCase(),now,now),
 sql("INSERT INTO leads(id,customer_id,service_id,location_id,project_description,urgency,status,service_selection_status,postal_code,submission_key,first_landing_page,first_touch_at,first_attribution_confidence,created_at,updated_at,network_consent_version,network_consented_at) VALUES(?,?,?,NULL,?,?,'NEW',?,?,?,?,?,?,?,?,?,?)",lead,customer,a.p_service_id??null,description.trim(),text(a.p_urgency).trim(),a.p_service_selection_status,a.p_postal_code,key,landing,landing?now:null,landing?'KNOWN':'UNKNOWN',now,now,name==='submit_network_request'?a.p_network_consent_version:null,name==='submit_network_request'?now:null),
 sql("INSERT INTO lead_status_events(id,lead_id,from_status,to_status,event_type,occurred_at) VALUES(?,?,NULL,'NEW','LeadCreated',?)",id(),lead,now)];
 if(name!=='submit_project_request')writes.push(...acquisitionWrites(lead,reference,now,a));
 try{await atomic(db,checks,writes);}catch(error){const existing=await one(db,sql('SELECT id FROM leads WHERE submission_key=?',key));if(existing)return submitIntake(db,name,a);throw error;}
 return result(lead);
}

function acquisitionWrites(lead:string,reference:string,now:string,a:Args) {
 const writes=[];const acquisition=a.p_acquisition;
 if(acquisition&&typeof acquisition==='object'&&Buffer.byteLength(JSON.stringify(acquisition))<=5000){const acq=acquisition as Record<string,unknown>;if(acq.first==null||acq.last==null)fail('invalid_acquisition');writes.push(sql("INSERT INTO lead_acquisition(lead_id,first_touch,last_touch,confidence,created_at) VALUES(?,?,?,'KNOWN',?) ON CONFLICT(lead_id) DO NOTHING",lead,JSON.stringify(acq.first),JSON.stringify(acq.last),now));}
 writes.push(sql("INSERT INTO lead_notification_outbox(id,lead_id,kind,public_reference,status,attempts,created_at) VALUES(?,?,'operations_new_lead',?,'PENDING',0,?) ON CONFLICT(lead_id,kind) DO NOTHING",id(),lead,reference,now));return writes;
}
