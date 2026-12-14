import type {D1Database} from '../types.ts';
import {type Args,activeActor,atomic,check,emailPredicate,fail,id,isHash,ok,one,requireText,sameLeadEvent,sql,stamp,text} from './common.ts';
export async function releaseAssignment(db:D1Database,a:Args) {
 const assignment=a.p_assignment_id,now=stamp(),reason=requireText(a.p_reason,'reason_required',1000);
 const found=await one(db,sql('SELECT lead_id,status FROM lead_assignments WHERE id=?',assignment));if(!found)fail('not_open');
 const checks=[activeActor(a.p_actor_user_id),check('not_open',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND status IN ('ASSIGNED','ACCEPTED'))",assignment),check('lead_closed',"EXISTS(SELECT 1 FROM leads WHERE id=? AND status IN ('ASSIGNED','ACCEPTED','CONTACTED','ESTIMATE'))",found.lead_id),check('homeowner_permission_required',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND (status<>'ACCEPTED' OR ?=1))",assignment,a.p_homeowner_requested===true),check('offer_still_open',"NOT EXISTS(SELECT 1 FROM lead_assignments a WHERE a.id=? AND a.status='ASSIGNED' AND julianday(coalesce(a.acceptance_due_at,(SELECT max(expires_at) FROM assignment_capabilities c WHERE c.assignment_id=a.id AND c.revoked_at IS NULL)))>julianday('now'))",assignment)];
 await atomic(db,checks,[sql("INSERT INTO lead_status_events(id,lead_id,from_status,to_status,event_type,occurred_at,note,actor_user_id) SELECT ?,l.id,l.status,'QUALIFIED','NetworkFallbackRequested',?,CASE WHEN a.status='ACCEPTED' THEN 'Operator recorded homeowner permission for another introduction. ' ELSE 'Unaccepted opportunity released. ' END||?,? FROM lead_assignments a JOIN leads l ON l.id=a.lead_id WHERE a.id=?",id(),now,reason,a.p_actor_user_id,assignment),sql('UPDATE assignment_capabilities SET revoked_at=? WHERE assignment_id=? AND revoked_at IS NULL',now,assignment),sql("UPDATE lead_assignments SET status='CANCELLED' WHERE id=?",assignment),sql("UPDATE leads SET status='QUALIFIED',updated_at=? WHERE id=?",now,found.lead_id)]);return ok();
}
export async function prepareCheckin(db:D1Database,a:Args) {
 const assignment=a.p_assignment_id,party=text(a.p_party),now=stamp(),invitation=id();
 if(!['HOMEOWNER','VENDOR'].includes(party)||!isHash(a.p_token_hash))fail('invalid_input');
 const emailSql=party==='HOMEOWNER'?'SELECT c.email FROM lead_assignments a JOIN leads l ON l.id=a.lead_id JOIN customers c ON c.id=l.customer_id WHERE a.id=?':'SELECT v.email FROM lead_assignments a JOIN vendors v ON v.id=a.vendor_id WHERE a.id=?';
 const last="SELECT status,created_at,sent_at FROM network_invitations WHERE assignment_id=? AND party=? ORDER BY created_at DESC,rowid DESC LIMIT 1";
 const checks=[activeActor(a.p_actor_user_id),check('assignment_closed',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND status IN ('ASSIGNED','ACCEPTED'))",assignment)];
 checks.push(party==='HOMEOWNER'?check('homeowner_checkin_not_permitted','EXISTS(SELECT 1 FROM lead_assignments a JOIN leads l ON l.id=a.lead_id WHERE a.id=? AND l.network_consent_version IS NOT NULL AND l.checkins_stopped_at IS NULL)',assignment):check('acceptance_required','EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND accepted_at IS NOT NULL)',assignment));
 checks.push(check('email_required',`EXISTS(SELECT 1 FROM (${emailSql}) e WHERE ${emailPredicate('e.email')})`,assignment),check('send_in_progress',`NOT EXISTS(SELECT 1 FROM (${last}) i WHERE i.status='SENDING' AND julianday(i.created_at)>julianday('now','-15 minutes'))`,assignment,party),check('inspect_uncertain_delivery',`?=1 OR NOT EXISTS(SELECT 1 FROM (${last}) i WHERE i.status IN ('SENDING','UNCERTAIN'))`,a.p_retry_uncertain===true,assignment,party),check('recently_sent',`NOT EXISTS(SELECT 1 FROM (${last}) i WHERE i.status='SENT' AND julianday(i.sent_at)>julianday('now','-24 hours'))`,assignment,party));
 const result=await atomic(db,checks,[sql('UPDATE network_invitations SET revoked_at=? WHERE assignment_id=? AND party=? AND revoked_at IS NULL',now,assignment,party),sql(`INSERT INTO network_invitations(id,assignment_id,party,token_hash,recipient,expires_at,status,created_at,actor_user_id) SELECT ?,?,?,?,lower(trim(e.email)),?,'SENDING',?,? FROM (${emailSql}) e`,invitation,assignment,party,a.p_token_hash,new Date(Date.parse(now)+14*86400000).toISOString().replace('Z','000Z'),now,a.p_actor_user_id,assignment)],sql('SELECT recipient FROM network_invitations WHERE id=?',invitation));
 return ok({invitation_id:invitation,recipient:result[0]?.recipient??null});
}
export async function finishCheckin(db:D1Database,a:Args) {
 if(!['SENT','FAILED','UNCERTAIN'].includes(text(a.p_status)))return false;
 await atomic(db,[check('not_pending',"EXISTS(SELECT 1 FROM network_invitations WHERE id=? AND status='SENDING')",a.p_invitation_id)],[sql('UPDATE network_invitations SET status=?,sent_at=?,error_code=? WHERE id=?',a.p_status,a.p_status==='SENT'?stamp():null,a.p_error==null?null:text(a.p_error).slice(0,100),a.p_invitation_id)]);return true;
}
export async function networkReport(db:D1Database,a:Args) {
 const hash=a.p_token_hash,now=stamp();
 const found=await one(db,sql("SELECT i.id,i.assignment_id,i.party FROM network_invitations i WHERE i.token_hash=? AND i.revoked_at IS NULL AND julianday(i.expires_at)>julianday('now') AND i.status<>'FAILED'",hash));if(!found)fail('unavailable');
 if(await one(db,sql('SELECT id FROM network_reports WHERE invitation_id=?',found.id)))return [{ok:true,error_code:'already_recorded'}];
 if(!['YES','NO','UNKNOWN'].includes(text(a.p_contact))||!['DISCUSSING','ESTIMATE','SCHEDULED','COMPLETED','DID_NOT_PROCEED','PENDING'].includes(text(a.p_outcome))||text(a.p_note).length>2000||typeof a.p_help_requested!=='boolean')fail('invalid_input');
 if(a.p_contact!=='YES'&&['ESTIMATE','SCHEDULED','COMPLETED'].includes(text(a.p_outcome)))fail('contact_required');
 const checks=[check('unavailable',"EXISTS(SELECT 1 FROM network_invitations WHERE id=? AND revoked_at IS NULL AND julianday(expires_at)>julianday('now') AND status<>'FAILED')",found.id)];
 if(a.p_outcome==='COMPLETED')checks.push(check('acceptance_required','EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND accepted_at IS NOT NULL)',found.assignment_id));
 if(a.p_rating!=null){if(found.party!=='HOMEOWNER'||a.p_contact!=='YES'||a.p_outcome!=='COMPLETED'||!Number.isInteger(a.p_rating)||Number(a.p_rating)<1||Number(a.p_rating)>5)fail('rating_not_eligible');checks.push(check('rating_not_eligible','EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND accepted_at IS NOT NULL)',found.assignment_id));}
 try{await atomic(db,checks,[sql('INSERT INTO network_reports(id,invitation_id,assignment_id,party,contact,outcome,rating,note,help_requested,created_at,disputed,excluded) VALUES(?,?,?,?,?,?,?,?,?,?,0,0)',id(),found.id,found.assignment_id,found.party,a.p_contact,a.p_outcome,a.p_rating??null,text(a.p_note).trim(),found.party==='HOMEOWNER'&&a.p_help_requested,now)]);}catch(error){if(await one(db,sql("SELECT r.id FROM network_reports r JOIN network_invitations i ON i.id=r.invitation_id WHERE i.id=? AND i.revoked_at IS NULL AND julianday(i.expires_at)>julianday('now') AND i.status<>'FAILED'",found.id)))return [{ok:true,error_code:'already_recorded'}];throw error;}
 return ok();
}
export async function stopCheckins(db:D1Database,a:Args) {
 const predicate="id IN(SELECT a.lead_id FROM network_invitations i JOIN lead_assignments a ON a.id=i.assignment_id WHERE i.token_hash=? AND i.party='HOMEOWNER' AND i.revoked_at IS NULL AND julianday(i.expires_at)>julianday('now'))";
 await atomic(db,[check('unavailable',`EXISTS(SELECT 1 FROM leads WHERE ${predicate})`,a.p_token_hash)],[sql(`UPDATE leads SET checkins_stopped_at=? WHERE ${predicate}`,stamp(),a.p_token_hash)]);return true;
}
export async function moderateReport(db:D1Database,a:Args) {
 if(!['DISPUTE','EXCLUDE','RESTORE'].includes(text(a.p_action)))return false;
 const reason=requireText(a.p_reason,'reason_required',1000),now=stamp();
 await atomic(db,[activeActor(a.p_actor_user_id),check('not_found','EXISTS(SELECT 1 FROM network_reports WHERE id=?)',a.p_report_id)],[sql('UPDATE network_reports SET disputed=?,excluded=? WHERE id=?',a.p_action==='DISPUTE',a.p_action==='EXCLUDE',a.p_report_id),sql('INSERT INTO network_review_events(id,report_id,actor_user_id,action,reason,created_at) VALUES(?,?,?,?,?,?)',id(),a.p_report_id,a.p_actor_user_id,a.p_action,reason,now)]);return true;
}
export async function recordPermission(db:D1Database,a:Args) {
 const reason=requireText(a.p_reason,'reason_required',1000),now=stamp();
 await atomic(db,[activeActor(a.p_actor_user_id),check('lead_not_found','EXISTS(SELECT 1 FROM leads WHERE id=?)',a.p_lead_id)],[sql("UPDATE leads SET network_consent_version='operator-confirmed-2026-10-08',network_consented_at=?,checkins_stopped_at=NULL WHERE id=?",now,a.p_lead_id),sameLeadEvent(a.p_lead_id,'NetworkFollowupPermissionRecorded',a.p_actor_user_id,reason,now)]);return true;
}
