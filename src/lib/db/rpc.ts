import type {D1Database, DatabaseResult} from './types.ts';
import {RpcFailure,type Args} from './rpc/common.ts';
import {submitIntake} from './rpc/intake.ts';
import {leadOperation,upsertVendor,assignVendor} from './rpc/admin.ts';
import {prepareNotification,finishNotification,releaseUnansweredAssignment,respondAssignment,reportProgress,claimNotifications} from './rpc/assignment.ts';
import {signup,reviewSignup} from './rpc/signup.ts';
import {releaseAssignment,prepareCheckin,finishCheckin,networkReport,stopCheckins,moderateReport,recordPermission} from './rpc/network.ts';
export const RPC_NAMES=[
 'submit_project_request','submit_project_request_with_acquisition','submit_network_request',
 'admin_transition_lead_status','admin_classify_lead_service','admin_classify_lead_location','admin_add_lead_note','admin_record_lead_outcome','admin_upsert_vendor','admin_assign_lead_to_vendor',
 'admin_prepare_vendor_notification','network_prepare_vendor_notification','admin_finish_vendor_notification','admin_release_unanswered_assignment','vendor_respond_to_assignment','network_respond_to_assignment','report_vendor_progress','claim_lead_notifications',
 'submit_vendor_signup','admin_review_vendor_signup','admin_release_network_assignment','admin_prepare_network_checkin','finish_network_checkin','submit_network_report','stop_network_checkins','admin_moderate_network_report','admin_record_network_permission',
] as const;
const booleans=new Set(['report_vendor_progress','finish_network_checkin','stop_network_checkins','admin_moderate_network_report','admin_record_network_permission']);
export async function executeRpc(db:D1Database,name:string,args:Args):Promise<DatabaseResult<unknown>> {
 if(!(RPC_NAMES as readonly string[]).includes(name))return {data:null,error:{code:'unknown_rpc',message:'Unknown database operation'}};
 try {
  let data:unknown;
  if(['submit_project_request','submit_project_request_with_acquisition','submit_network_request'].includes(name))data=await submitIntake(db,name,args);
  else if(['admin_transition_lead_status','admin_classify_lead_service','admin_classify_lead_location','admin_add_lead_note','admin_record_lead_outcome'].includes(name))data=await leadOperation(db,name,args);
  else if(name==='admin_upsert_vendor')data=await upsertVendor(db,args);
  else if(name==='admin_assign_lead_to_vendor')data=await assignVendor(db,args);
  else if(['admin_prepare_vendor_notification','network_prepare_vendor_notification'].includes(name))data=await prepareNotification(db,name,args);
  else if(name==='admin_finish_vendor_notification')data=await finishNotification(db,args);
  else if(name==='admin_release_unanswered_assignment')data=await releaseUnansweredAssignment(db,args);
  else if(['vendor_respond_to_assignment','network_respond_to_assignment'].includes(name))data=await respondAssignment(db,name,args);
  else if(name==='report_vendor_progress')data=await reportProgress(db,args);
  else if(name==='claim_lead_notifications')data=await claimNotifications(db);
  else if(name==='submit_vendor_signup')data=await signup(db,args);
  else if(name==='admin_review_vendor_signup')data=await reviewSignup(db,args);
  else if(name==='admin_release_network_assignment')data=await releaseAssignment(db,args);
  else if(name==='admin_prepare_network_checkin')data=await prepareCheckin(db,args);
  else if(name==='finish_network_checkin')data=await finishCheckin(db,args);
  else if(name==='submit_network_report')data=await networkReport(db,args);
  else if(name==='stop_network_checkins')data=await stopCheckins(db,args);
  else if(name==='admin_moderate_network_report')data=await moderateReport(db,args);
  else data=await recordPermission(db,args);
  return {data,error:null};
 } catch(error) {
  if(error instanceof RpcFailure) {
   if(booleans.has(name))return {data:false,error:null};
   if(['submit_project_request','submit_project_request_with_acquisition','submit_network_request'].includes(name))return {data:null,error:{code:'22023',message:error.code}};
   return {data:[{ok:false,error_code:error.code}],error:null};
  }
  return {data:null,error:{code:'d1_operation_failed',message:'Database operation failed'}};
 }
}
