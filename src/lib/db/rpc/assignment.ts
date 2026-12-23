import type {D1Database} from '../types.ts';
import {type Args,activeActor,atomic,check,event,fail,id,isHash,nullable,ok,one,rows,sql,stamp,text} from './common.ts';
export async function prepareNotification(db:D1Database,name:string,a:Args) {
 const assignment=a.p_assignment_id,now=stamp(),rawExpiry=text(a.p_expires_at),hours=Number(a.p_acceptance_hours);
 const expires=Number.isFinite(Date.parse(rawExpiry))?new Date(rawExpiry).toISOString().replace('Z','000Z'):rawExpiry;
 if(!isHash(a.p_token_hash))fail('invalid_token');
 if(!Number.isFinite(Date.parse(expires))||Date.parse(expires)<=Date.parse(now)||Date.parse(expires)>Date.parse(now)+73*3600000)fail('invalid_expiry');
 if(name==='network_prepare_vendor_notification'&&(!Number.isInteger(hours)||hours<1||hours>72))fail('invalid_deadline');
 const checks=[activeActor(a.p_actor_user_id),check('invalid_expiry',"julianday(?)>julianday('now') AND julianday(?)<=julianday('now','+73 hours')",expires,expires),check('assignment_not_found','EXISTS(SELECT 1 FROM lead_assignments WHERE id=?)',assignment),check('assignment_not_open',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND status='ASSIGNED')",assignment),check('already_sent',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND notification_status IS NOT 'SENT')",assignment),check('vendor_email_required',"EXISTS(SELECT 1 FROM lead_assignments a JOIN vendors v ON v.id=a.vendor_id WHERE a.id=? AND length(trim(coalesce(v.email,'')))>0)",assignment)];
 const writes=[sql('UPDATE assignment_capabilities SET revoked_at=? WHERE assignment_id=? AND revoked_at IS NULL',now,assignment),sql('INSERT INTO assignment_capabilities(id,assignment_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)',id(),assignment,a.p_token_hash,expires,now),sql("UPDATE lead_assignments SET notification_status='PENDING',notification_attempted_at=?,notification_sent_at=NULL,notification_error=NULL WHERE id=?",now,assignment)];
 if(name==='network_prepare_vendor_notification')writes.push(sql('UPDATE lead_assignments SET acceptance_due_at=? WHERE id=?',new Date(Math.min(Date.parse(expires),Date.parse(now)+hours*3600000)).toISOString().replace('Z','000Z'),assignment));
 const result=await atomic(db,checks,writes,sql('SELECT v.email AS vendor_email FROM lead_assignments a JOIN vendors v ON v.id=a.vendor_id WHERE a.id=?',assignment));return ok({vendor_email:result[0]?.vendor_email??null});
}
export async function finishNotification(db:D1Database,a:Args) {
 if(!['SENT','FAILED'].includes(text(a.p_status)))fail('invalid_status');
 const now=stamp(),status=a.p_status,error=status==='FAILED'?(nullable(a.p_error)?.slice(0,300)||'delivery_failed'):null;
 await atomic(db,[check('not_pending',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND notification_status='PENDING')",a.p_assignment_id)],[sql("UPDATE lead_assignments SET notification_status=?,notification_sent_at=CASE WHEN ?='SENT' THEN ? ELSE notification_sent_at END,notification_error=? WHERE id=?",status,status,now,error,a.p_assignment_id)]);return ok();
}
/** Operator-initiated release. A response or send that wins the race blocks cancellation. */
export async function releaseUnansweredAssignment(db: D1Database, args: Args) {
  const { p_lead_id: lead, p_assignment_id: assignment, p_actor_user_id: actor } = args;
  const now = stamp();
  await atomic(db, [
    activeActor(actor),
    check('not_open', `EXISTS (
      SELECT 1 FROM lead_assignments a JOIN leads l ON l.id=a.lead_id
      WHERE a.id=? AND l.id=? AND l.archived_at IS NULL
        AND l.status='ASSIGNED' AND a.status='ASSIGNED'
        AND a.accepted_at IS NULL AND a.passed_at IS NULL
    )`, assignment, lead),
    check('notification_pending',
      "NOT EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND notification_status='PENDING')", assignment),
  ], [
    sql('UPDATE assignment_capabilities SET revoked_at=? WHERE assignment_id=? AND revoked_at IS NULL', now, assignment),
    sql("UPDATE lead_assignments SET status='CANCELLED' WHERE id=?", assignment),
    sql("UPDATE leads SET status='QUALIFIED',updated_at=? WHERE id=?", now, lead),
    event(lead, 'ASSIGNED', 'QUALIFIED', 'VendorAssignmentReleased', actor,
      `Released unanswered assignment ${assignment} for manual reassignment.`, now),
  ]);
  return ok();
}

export async function respondAssignment(db:D1Database,name:string,a:Args) {
 if(!isHash(a.p_token_hash)||!['ACCEPT','PASS'].includes(text(a.p_action)))fail('unavailable');
 const now=stamp(),hash=a.p_token_hash;
 const found=await one(db,sql("SELECT c.assignment_id,a.lead_id,a.status FROM assignment_capabilities c JOIN lead_assignments a ON a.id=c.assignment_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND julianday(c.expires_at)>julianday('now')",hash));
 if(!found)fail('unavailable');
 if(found.status==='ACCEPTED'||found.status==='PASSED')return [{ok:false,error_code:found.status==='ACCEPTED'?'already_accepted':'already_passed',lead_id:found.lead_id}];
 const checks=[check('unavailable',"EXISTS(SELECT 1 FROM assignment_capabilities WHERE token_hash=? AND revoked_at IS NULL AND julianday(expires_at)>julianday('now'))",hash),check('unavailable',"EXISTS(SELECT 1 FROM lead_assignments a JOIN leads l ON l.id=a.lead_id WHERE a.id=? AND a.status='ASSIGNED' AND l.status='ASSIGNED' AND l.archived_at IS NULL)",found.assignment_id)];
 if(name==='network_respond_to_assignment')checks.push(check('offer_expired',"EXISTS(SELECT 1 FROM lead_assignments WHERE id=? AND (acceptance_due_at IS NULL OR julianday(acceptance_due_at)>julianday('now')))",found.assignment_id));
 const accept=a.p_action==='ACCEPT',to=accept?'ACCEPTED':'QUALIFIED';
 try{await atomic(db,checks,[sql(`UPDATE lead_assignments SET status=?,${accept?'accepted_at':'passed_at'}=? WHERE id=?`,accept?'ACCEPTED':'PASSED',now,found.assignment_id),sql('UPDATE leads SET status=?,updated_at=? WHERE id=?',to,now,found.lead_id),event(found.lead_id,'ASSIGNED',to,accept?'VendorAccepted':'VendorPassed',null,null,now)]);}catch(error){const terminal=await one(db,sql("SELECT a.status FROM assignment_capabilities c JOIN lead_assignments a ON a.id=c.assignment_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND julianday(c.expires_at)>julianday('now')",hash));if(terminal?.status==='ACCEPTED'||terminal?.status==='PASSED')return [{ok:false,error_code:terminal.status==='ACCEPTED'?'already_accepted':'already_passed',lead_id:found.lead_id}];throw error;}
 return ok({lead_id:found.lead_id});
}
export async function reportProgress(db:D1Database,a:Args) {
 if(!['CONTACTED','ESTIMATE_SENT','SCHEDULED','COMPLETED','DISQUALIFIED','UNREACHABLE'].includes(text(a.p_status))||text(a.p_note).length>1000)return false;
 const now=stamp(),report=id(),note=text(a.p_note).trim(),hash=a.p_token_hash;
 const permitted="EXISTS(SELECT 1 FROM assignment_capabilities c JOIN lead_assignments a ON a.id=c.assignment_id JOIN leads l ON l.id=a.lead_id WHERE c.token_hash=? AND c.revoked_at IS NULL AND julianday(c.expires_at)>julianday('now') AND a.status='ACCEPTED' AND l.archived_at IS NULL AND l.status NOT IN ('INVALID','DUPLICATE','UNSERVICEABLE','LOST','WON'))";
 await atomic(db,[check('unavailable',permitted,hash)],[sql("INSERT INTO vendor_progress_reports(id,assignment_id,status,note,created_at) SELECT ?,c.assignment_id,?,?,? FROM assignment_capabilities c WHERE c.token_hash=? AND NOT EXISTS(SELECT 1 FROM (SELECT status,note FROM vendor_progress_reports WHERE assignment_id=c.assignment_id ORDER BY created_at DESC,rowid DESC LIMIT 1) r WHERE r.status=? AND r.note=?)",report,a.p_status,note,now,hash,a.p_status,note),sql('UPDATE leads SET updated_at=? WHERE id IN(SELECT a.lead_id FROM lead_assignments a JOIN vendor_progress_reports r ON r.assignment_id=a.id WHERE r.id=?)',now,report)]);return true;
}
export async function claimNotifications(db:D1Database) {
 return rows(db,sql("UPDATE lead_notification_outbox SET status='SENDING',locked_at=?,attempts=attempts+1 WHERE status='PENDING' AND id IN(SELECT id FROM lead_notification_outbox WHERE status='PENDING' ORDER BY created_at,id LIMIT 10) RETURNING *",stamp()));
}
