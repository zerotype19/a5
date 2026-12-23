import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLeadWorkQueue, type QueueAssignment, type QueueLead } from "../src/lib/admin/work-queue.ts";
import { isUnansweredOverdue } from "../src/lib/admin/unanswered.ts";

const sent = "2026-12-10T12:00:00.123000Z";
const deadline = "2026-12-11T12:00:00.123Z";
const lead: QueueLead = {id:"example",status:"ASSIGNED",created_at:"2026-12-01T00:00:00Z"};
const current: QueueAssignment = {
  id:"latest",lead_id:lead.id,status:"ASSIGNED",assigned_at:"2026-12-09T00:00:00Z",
  notification_status:"SENT",notification_sent_at:sent,
};
const link = {assignment_id:current.id,expires_at:"2026-12-13T12:00:00.123Z",revoked_at:null};

test("a successful vendor email reaches the 24-hour alert exactly at the deadline",()=>{
  const time = Date.parse(deadline);
  assert.equal(isUnansweredOverdue(sent,time-1),false);
  assert.equal(isUnansweredOverdue(sent,time),true);
  assert.equal(isUnansweredOverdue(null,time),false);
  assert.equal(isUnansweredOverdue("invalid",time),false);
  const waiting = buildLeadWorkQueue([lead],[current],[link],new Date(time-1).toISOString(),true)[0];
  assert.equal(waiting.action,"Forwarded to vendor");
  const rows = buildLeadWorkQueue([lead,{...lead,id:"new",status:"NEW"},{...lead,id:"qualified",status:"QUALIFIED"}],[current],[link],deadline,true);
  assert.deepEqual(rows.map(r=>r.priority),[0,0,0]);
  assert.equal(rows[0].id,lead.id);
  assert.equal(rows[0].action,"No response in 24 hours");
  assert.equal(rows[0].since,deadline);
  assert.equal(rows[0].href,"/admin/leads/example#assignment");
  assert.match(rows[0].detail,/Reassign lead in step 3/);
});

test("no response stays actionable after the link expires, including a due follow-up",()=>{
  const [row] = buildLeadWorkQueue([{...lead,follow_up_at:deadline}],[current],[link],link.expires_at,true);
  assert.equal(row.priority,0);
  assert.match(row.detail,/no longer active/);
  assert.match(row.detail,/scheduled follow-up/);
  const [review] = buildLeadWorkQueue([lead],[current],[link],deadline,false);
  assert.match(review.detail,/Review the assignment/);
  assert.doesNotMatch(review.detail,/Reassign lead/);
});

test("a new assignment resets the timer, independent of prior vendors, lead age or assignment date",()=>{
  const fresh = {...current,id:"new-offer",assigned_at:deadline,notification_sent_at:deadline};
  const rows = buildLeadWorkQueue([lead],[{...current,status:"CANCELLED"},fresh],[link,{...link,assignment_id:fresh.id}],deadline,true);
  assert.equal(rows.length,1);
  assert.equal(rows[0].action,"Forwarded to vendor");
});

test("delivery issues, missing send dates, acceptance, pass and closed leads do not raise unanswered alerts",()=>{
  for (const notification_status of ["FAILED","PENDING",null]){
    const [task] = buildLeadWorkQueue([lead],[{...current,notification_status}],[link],deadline,true);
    assert.equal(task.priority,1);
    assert.match(task.action,/delivery/);
  }
  for (const notification_sent_at of [null,"invalid"]){
    const [task] = buildLeadWorkQueue([lead],[{...current,notification_sent_at}],[link],deadline,true);
    assert.equal(task.action,"Check assignment delivery");
  }
  const [accepted] = buildLeadWorkQueue([{...lead,status:"ACCEPTED"}],[{...current,status:"ACCEPTED"}],[link],deadline,true);
  assert.equal(accepted.action,"Confirm homeowner contact");
  const [passed] = buildLeadWorkQueue([{...lead,status:"QUALIFIED"}],[{...current,status:"PASSED"}],[link],deadline,true);
  assert.equal(passed.action,"Assign a vendor");
  assert.deepEqual(buildLeadWorkQueue([{...lead,status:"WON"}],[current],[link],deadline,true),[]);
});
