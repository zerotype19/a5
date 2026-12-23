import {createDatabase} from '../db/client.ts';
import type {D1Database} from '../db/types.ts';
import {getServiceById,type ServiceId} from '../../../config/services.ts';
import {getLocationById,type LocationId} from '../../../config/locations.ts';
/** Server-only delivery runner shared by the scheduled Worker and manual CLI. */
export type AlertEnvironment = {
  ENABLE_OPERATIONS_ALERTS?: string;
  DB?: D1Database;
  A5_WRITE_FREEZE?: string;
  A5_STAGING?: string;
  RESEND_API_KEY?: string;
  OPERATIONS_ALERT_EMAIL?: string;
};
export async function processOperationsAlerts(env: AlertEnvironment, request: typeof fetch = fetch) {
  if (env.ENABLE_OPERATIONS_ALERTS !== "true" || env.A5_WRITE_FREEZE === "true" || env.A5_STAGING === "true") return {enabled:false, claimed:0, sent:0, failed:0};
  const {RESEND_API_KEY:emailKey,OPERATIONS_ALERT_EMAIL:to} = env;
  if (!env.DB || !emailKey || !to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("Missing operations delivery configuration");
  const db=createDatabase(env.DB);
  const claimed=await db.rpc('claim_lead_notifications',{});
  if(claimed.error)throw Error('Unable to claim operations alerts');
  const jobs=claimed.data as Array<{id:string;lead_id:string;public_reference:string;kind?:string}>;
  if(!Array.isArray(jobs))throw Error('Invalid operations claim response');
  let sent=0,failed=0;
  for (const job of jobs) {
    let failure: string | null=null;
    try {
      const detail=await db.from('leads').select('service_id,location_id,postal_code,archived_at,customers(email)').eq('id',job.lead_id).maybeSingle();
      if(detail.error)throw Error('lead_lookup');
      const lead=detail.data as {service_id:string|null;location_id:string|null;postal_code:string|null;archived_at:string|null;customers:{email:string}|null}|null;
      if(!lead||lead.archived_at)throw Error('request_unavailable');
      const service=getServiceById(lead.service_id as ServiceId)?.name??'Home service';
      const location=getLocationById(lead.location_id as LocationId)?.name??(lead.postal_code?`ZIP ${lead.postal_code}`:'Location to review');
      const receipt=job.kind==='homeowner_receipt';
      const recipient=receipt?lead.customers?.email:to;
      if(!recipient||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))throw Error('recipient_missing');
      const subject=receipt?`We received your ${service.toLowerCase()} request — ${job.public_reference}`:`${service} in ${location} — new request ${job.public_reference}`;
      const text=receipt?`Thanks for contacting A5 Home Services. We received your request for ${service.toLowerCase()} in ${location}.\n\nReference: ${job.public_reference}\n\nWe’ll look for a local pro for your job. Once a pro accepts your request, they can contact you to discuss pricing and scheduling.\n\nFree to request. No obligation to hire. Your request is not a booked appointment.\n\nQuestions or changes? Reply to this email or call (973) 437-5517.`:`A new homeowner request is ready for review.\nService: ${service}\nLocation: ${location}\nReference: ${job.public_reference}\nOpen A5 Operations: https://www.a5homeservices.com/admin/leads/${job.lead_id}\n\nSign in with your A5 admin email. Cloudflare will send a code if needed.\nReview the request, save the service and town, then qualify the lead to choose a vendor.`;
      const response=await request("https://api.resend.com/emails",{method:"POST",signal:AbortSignal.timeout(10000),headers:{Authorization:`Bearer ${emailKey}`,"Content-Type":"application/json","Idempotency-Key":`a5-operations-${job.id}`},body:JSON.stringify({from:"A5 Home Services <hello@a5homeservices.com>",to:[recipient],subject,text,reply_to:"hello@a5homeservices.com"})});
      if (!response.ok) failure=`provider_${response.status}`;
      else if (typeof (await response.json() as {id?:unknown}).id !== "string") failure="delivery_uncertain";
    } catch {failure="delivery_uncertain";}
    const update=await db.from('lead_notification_outbox').update({status:failure?'FAILED':'SENT',sent_at:failure?null:new Date().toISOString(),last_error:failure}).eq('id',job.id).eq('status','SENDING').select('id');
    if(update.error||update.data?.length!==1)throw Error('Delivery state update failed; inspect SENDING jobs before retry');
    if(failure)failed++;else sent++;
  }
  return {enabled:true,claimed:jobs.length,sent,failed};
}
