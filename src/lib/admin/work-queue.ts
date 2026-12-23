import {hasVendorEmail} from './vendor-contact.ts';
import {publicReferenceFromLeadId} from './format.ts';
import {isUnansweredOverdue,UNANSWERED_AFTER_MS} from './unanswered.ts';
import type {LeadStatus} from '../db/schema.ts';
export type QueueLead={id:string;status:LeadStatus;created_at:string;updated_at?:string;follow_up_at?:string|null};
export type QueueAssignment={id:string;lead_id:string;status:string;assigned_at:string;notification_status:string|null;notification_sent_at:string|null};
export type QueueCapability={assignment_id:string;expires_at:string;revoked_at:string|null};
export type WorkItem={id:string;kind:'request'|'vendor';title:string;action:string;detail:string;href:string;priority:number;since:string};
const terminal=new Set(['WON','LOST','INVALID','DUPLICATE','UNSERVICEABLE']);
export function buildLeadWorkQueue(leads:QueueLead[],assignments:QueueAssignment[],capabilities:QueueCapability[],now:string,canReassign=false):WorkItem[]{
 const time=Date.parse(now);
 const nextStep=canReassign?'Use Reassign lead in step 3 to choose another vendor.':'Review the assignment in step 3.';
 return leads.filter(l=>!terminal.has(l.status)).map(l=>{
  const base={id:l.id,kind:'request' as const,title:publicReferenceFromLeadId(l.id),href:`/admin/leads/${l.id}`,since:l.updated_at??l.created_at};
  const due=l.follow_up_at&&Date.parse(l.follow_up_at)<=time;
  if(l.status==='NEW')return{...base,action:'Review request',detail:'Review the project, service and location.',priority:0};
  if(l.status==='QUALIFIED')return{...base,action:'Assign a vendor',detail:'Choose a vendor and forward the free lead.',priority:0};
  if(l.status==='ASSIGNED'){
   const current=assignments.filter(a=>a.lead_id===l.id&&a.status==='ASSIGNED').sort((a,b)=>b.assigned_at.localeCompare(a.assigned_at))[0];
   if(!current)return{...base,action:'Review assignment',detail:'No open assignment was found for this assigned request.',priority:0};
   if(current.notification_status==='FAILED')return{...base,action:'Resolve delivery failure',detail:'The assignment email failed. Review the recipient and retry from the lead.',priority:1};
   if(current.notification_status!=='SENT')return{...base,action:'Check assignment delivery',detail:current.notification_status==='PENDING'?'Email delivery is pending; inspect the latest attempt before retrying.':'No sent assignment email is recorded.',priority:1};
   const valid=capabilities.some(c=>c.assignment_id===current.id&&!c.revoked_at&&Date.parse(c.expires_at)>time);
   const sent=current.notification_sent_at;
   if(sent && isUnansweredOverdue(sent,time)){
    const flaggedAt=Date.parse(sent)+UNANSWERED_AFTER_MS;
    return{...base,href:`${base.href}#assignment`,priority:0,
     action:'No response in 24 hours',
     detail:`${valid?'The vendor has not accepted or passed.':'The vendor link is no longer active.'} ${nextStep}${due?' Your scheduled follow-up is also due.':''}`,
     since:Date.parse(base.since)>flaggedAt?base.since:new Date(flaggedAt).toISOString()};
   }
   if(!valid)return{...base,href:`${base.href}#assignment`,action:'Review inactive vendor link',detail:`The vendor cannot use this link. ${nextStep}`,priority:0};
   if(!sent || !Number.isFinite(Date.parse(sent)))return{...base,action:'Check assignment delivery',detail:'The vendor email is marked sent without a valid send time. Check the assignment history.',priority:1};
   return{...base,action:due?'Follow up on forwarded lead':'Forwarded to vendor',detail:due?'The scheduled follow-up is due.':'Waiting for the vendor to accept or pass.',priority:due?2:5,since:l.follow_up_at??sent};
  }
  if(due)return{...base,action:'Follow up on project',detail:'The scheduled follow-up is due. Record progress or choose the next follow-up date.',priority:2,since:l.follow_up_at!};
  if(l.follow_up_at)return{...base,action:'Scheduled follow-up',detail:'A future follow-up is recorded; open the request for details.',priority:6,since:l.follow_up_at};
  return{...base,action:l.status==='ACCEPTED'?'Confirm homeowner contact':l.status==='CONTACTED'?'Check estimate progress':'Record project outcome',detail:'Record the next step and set a follow-up date.',priority:3};
 }).sort((a,b)=>a.priority-b.priority||b.since.localeCompare(a.since)||a.id.localeCompare(b.id));
}
/** Public business email is sufficient for forwarding; no onboarding/capacity gate. */
export function buildVendorWorkQueue(vendors:{id:string;businessName:string;status:string;email:string|null;phone:string|null;discoveryNotes?:string|null}[]):WorkItem[]{
 return vendors.filter(v=>v.status!=='PAUSED'&&!hasVendorEmail(v.email)).map(v=>({
  id:`vendor-${v.id}`,kind:'vendor' as const,title:v.businessName,
  action:v.email?.trim()?'Correct email address':'Find business email',
  detail:'Inactive until a usable business email is added. Then set Active to resume forwarding; no availability or onboarding confirmation is required.',
  href:`/admin/vendors/${v.id}`,priority:4,since:''
 })).sort((a,b)=>a.title.localeCompare(b.title));
}
