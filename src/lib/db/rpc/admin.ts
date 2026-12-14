import type {D1Database} from '../types.ts';
import {type Args,activeActor,atomic,check,emailPredicate,event,fail,id,leadExists,nullable,ok,requireText,sameLeadEvent,sql,stamp,stampAfter,text} from './common.ts';
export async function leadOperation(db:D1Database,name:string,a:Args) {
 const lead=a.p_lead_id, actor=a.p_actor_user_id;let now=stamp();
 const checks=[activeActor(actor),leadExists(lead)];
 if(name==='admin_add_lead_note') {
  const body=requireText(a.p_body,'invalid_note_body'),note=id();
  await atomic(db,checks,[sql('INSERT INTO lead_notes(id,lead_id,body,created_by,created_at) VALUES(?,?,?,?,?)',note,lead,body,actor,now)]);return ok({note_id:note});
 }
 if(name==='admin_classify_lead_service'||name==='admin_classify_lead_location') {
  const service=name.endsWith('_service'),value=service?a.p_service_id:a.p_location_id;
  checks.push(check(service?'unknown_service':'unknown_location',`EXISTS(SELECT 1 FROM ${service?'services':'locations'} WHERE id=?)`,value??null));
  if(service)checks.push(check('not_classifiable',"EXISTS(SELECT 1 FROM leads WHERE id=? AND service_selection_status='NOT_SURE')",lead),check('already_classified','EXISTS(SELECT 1 FROM leads WHERE id=? AND service_id IS NULL)',lead));
  const note=service?`service_id=${value}`:`location_id=${value}`;
  const ledger=service?sameLeadEvent(lead,'ServiceClassified',actor,note,now):sql("INSERT INTO lead_status_events(id,lead_id,from_status,to_status,event_type,occurred_at,note,actor_user_id) SELECT ?,id,status,status,'LocationClassified',?,?||coalesce('; postal_code='||postal_code,''),? FROM leads WHERE id=?",id(),now,note,actor,lead);
  await atomic(db,checks,[sql(`UPDATE leads SET ${service?'service_id':'location_id'}=?,updated_at=? WHERE id=?`,value,now,lead),ledger]);return ok();
 }
 if(name==='admin_transition_lead_status') {
  const from=a.p_expected_status,to=a.p_to_status;
  if(to==='ASSIGNED')fail('assignment_required');if(to==='ACCEPTED'||from==='ASSIGNED')fail('vendor_response_required');
  if(!from||!to)fail('invalid_status');if(from===to)fail('noop_transition');
  const type=requireText(a.p_event_type,'invalid_event_type');
  checks.push(check('stale_status','EXISTS(SELECT 1 FROM leads WHERE id=? AND status=?)',lead,from));
  await atomic(db,checks,[sql('UPDATE leads SET status=?,updated_at=? WHERE id=?',to,now,lead),event(lead,from,to,type,actor,nullable(a.p_note),now)]);return ok({from_status:from,to_status:to});
 }
 if(name==='admin_record_lead_outcome') {
  now=stampAfter(a.p_expected_updated_at);
  const from=text(a.p_expected_status),to=text(a.p_to_status);
  if(!((['QUALIFIED','ACCEPTED','CONTACTED','ESTIMATE','WON','LOST'].includes(from)&&to===from)||(from==='QUALIFIED'&&to==='LOST')||(from==='ACCEPTED'&&['CONTACTED','LOST'].includes(to))||(from==='CONTACTED'&&['ESTIMATE','LOST'].includes(to))||(from==='ESTIMATE'&&['WON','LOST'].includes(to))))fail('invalid_transition');
  for(const v of [a.p_estimated_value,a.p_actual_value])if(v!=null&&(!Number.isFinite(Number(v))||Number(v)<0||Number(v)>9999999999.99||!/^\d+(?:\.\d{1,2})?$/.test(String(v))))fail('invalid_value');
  const reason=to==='LOST'?requireText(a.p_loss_reason,'loss_reason_required'):null;
  if(a.p_follow_up_at!=null&&!Number.isFinite(Date.parse(text(a.p_follow_up_at))))fail('invalid_follow_up');
  checks.push(check('stale_status','EXISTS(SELECT 1 FROM leads WHERE id=? AND status=? AND updated_at=?)',lead,from,a.p_expected_updated_at??null));
  const follow=['WON','LOST'].includes(to)||a.p_follow_up_at==null?null:new Date(text(a.p_follow_up_at)).toISOString().replace('Z','000Z');
  const money=(value:unknown)=>{if(value==null)return null;const [whole,fraction='']=String(value).split('.');return `${whole}.${fraction.padEnd(2,'0')}`;};
  const eventType=to===from?'OutcomeDetailsUpdated':to==='CONTACTED'?'CustomerContacted':to==='ESTIMATE'?'EstimateCreated':to==='WON'?'LeadWon':'LeadLost';
  await atomic(db,checks,[sql("UPDATE leads SET status=?,estimated_project_value=?,actual_project_value=?,contacted_at=CASE WHEN ?='CONTACTED' THEN coalesce(contacted_at,?) ELSE contacted_at END,estimate_recorded_at=CASE WHEN ?='ESTIMATE' THEN coalesce(estimate_recorded_at,?) ELSE estimate_recorded_at END,closed_at=CASE WHEN ? IN ('WON','LOST') THEN coalesce(closed_at,?) ELSE closed_at END,loss_reason=?,follow_up_at=?,updated_at=? WHERE id=?",to,money(a.p_estimated_value),money(a.p_actual_value),to,now,to,now,to,now,reason,follow,now,lead),event(lead,from,to,eventType,actor,JSON.stringify({estimated_project_value:a.p_estimated_value??null,actual_project_value:a.p_actual_value??null,follow_up_at:follow,loss_reason:reason}),now)]);return ok();
 }
 fail('unknown_rpc');
}
export async function upsertVendor(db:D1Database,a:Args) {
 const vendor=a.p_vendor_id??id(),now=stamp(),business=requireText(a.p_business_name,'invalid_business_name',160);
 if(typeof a.p_accepting_leads!=='boolean'||typeof a.p_insurance_verified!=='boolean'||!['DISCOVERED','APPROVED','ACTIVE','PAUSED','INACTIVE'].includes(text(a.p_status)))fail('invalid_input');
 if(a.p_accepting_leads&&a.p_status!=='ACTIVE')fail('accepting_requires_active');
 if(!Array.isArray(a.p_service_ids)||!Array.isArray(a.p_location_ids))fail('invalid_input');
 const services=JSON.stringify(a.p_service_ids),locations=JSON.stringify(a.p_location_ids);
 const checks=[activeActor(a.p_actor_user_id),check('unknown_service',"NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM services s WHERE s.id=j.value))",services),check('unknown_location',"NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM locations l WHERE l.id=j.value))",locations)];
 if(a.p_vendor_id)checks.push(check('vendor_not_found','EXISTS(SELECT 1 FROM vendors WHERE id=?)',vendor));
 const columns=['business_name','contact_name','phone','email','website','source','source_url','discovery_notes','status','accepting_leads','registration_number','license_number','insurance_verified','credentials_notes'];
 const values=[business,nullable(a.p_contact_name),nullable(a.p_phone),nullable(a.p_email)?.toLowerCase()??null,nullable(a.p_website),nullable(a.p_source),nullable(a.p_source_url),nullable(a.p_discovery_notes),a.p_status,a.p_accepting_leads,nullable(a.p_registration_number),nullable(a.p_license_number),a.p_insurance_verified,nullable(a.p_credentials_notes)];
 const write=a.p_vendor_id?sql(`UPDATE vendors SET ${columns.map(c=>`${c}=?`).join(',')},updated_at=? WHERE id=?`,...values,now,vendor):sql(`INSERT INTO vendors(id,${columns.join(',')},created_at,updated_at) VALUES(${Array(columns.length+3).fill('?').join(',')})`,vendor,...values,now,now);
 await atomic(db,checks,[write,sql('DELETE FROM vendor_services WHERE vendor_id=?',vendor),sql('DELETE FROM vendor_locations WHERE vendor_id=?',vendor),sql("INSERT INTO vendor_services(vendor_id,service_id) SELECT ?,value FROM json_each(?) WHERE value IS NOT NULL AND value<>'' GROUP BY value",vendor,services),sql("INSERT INTO vendor_locations(vendor_id,location_id) SELECT ?,value FROM json_each(?) WHERE value IS NOT NULL AND value<>'' GROUP BY value",vendor,locations)]);return ok({vendor_id:vendor});
}
export async function assignVendor(db:D1Database,a:Args) {
 const lead=a.p_lead_id,vendor=a.p_vendor_id,assignment=id(),now=stamp();
 const checks=[activeActor(a.p_actor_user_id),leadExists(lead),check('stale_status',"EXISTS(SELECT 1 FROM leads WHERE id=? AND status='QUALIFIED' AND archived_at IS NULL)",lead),check('active_assignment_exists',"NOT EXISTS(SELECT 1 FROM lead_assignments WHERE lead_id=? AND status IN ('ASSIGNED','ACCEPTED'))",lead),check('vendor_previously_passed',"NOT EXISTS(SELECT 1 FROM lead_assignments WHERE lead_id=? AND vendor_id=? AND status='PASSED')",lead,vendor),check('vendor_not_eligible',`EXISTS(SELECT 1 FROM vendors v JOIN leads l ON l.id=? WHERE v.id=? AND v.status='ACTIVE' AND v.archived_at IS NULL AND ${emailPredicate('v.email',true)} AND EXISTS(SELECT 1 FROM vendor_services vs WHERE vs.vendor_id=v.id AND vs.service_id=l.service_id) AND EXISTS(SELECT 1 FROM vendor_locations vl WHERE vl.vendor_id=v.id AND vl.location_id=l.location_id))`,lead,vendor)];
 await atomic(db,checks,[sql("INSERT INTO lead_assignments(id,lead_id,vendor_id,status,assigned_at,assigned_by) VALUES(?,?,?,'ASSIGNED',?,?)",assignment,lead,vendor,now,a.p_actor_user_id),sql("UPDATE leads SET status='ASSIGNED',updated_at=? WHERE id=?",now,lead),event(lead,'QUALIFIED','ASSIGNED','VendorAssigned',a.p_actor_user_id,null,now)]);return ok({assignment_id:assignment});
}
