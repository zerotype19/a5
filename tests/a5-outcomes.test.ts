import assert from "node:assert/strict";
import {describe,it} from "node:test";
import {canRecordOutcome,validateOutcome} from "../src/lib/admin/outcomes.ts";
import {migrationDB} from "./helpers/d1-sqlite.ts";
import {withCloudflareEnv} from "../src/lib/cloudflare/context.ts";
import {processOperationsAlerts} from "../src/lib/marketing/operations-alerts.ts";

describe("Lead outcomes",()=>{
 it("permits confirmed sequential progress and prevents skipped/reopened outcomes",()=>{
  for(const [from,to] of [["ACCEPTED","CONTACTED"],["CONTACTED","ESTIMATE"],["ESTIMATE","WON"],["ACCEPTED","LOST"],["WON","WON"]] as const)assert.equal(canRecordOutcome(from,to),true);
  for(const [from,to] of [["NEW","WON"],["ASSIGNED","CONTACTED"],["ACCEPTED","WON"],["WON","CONTACTED"],["LOST","WON"]] as const)assert.equal(canRecordOutcome(from,to),false);
 });
 const base={from:"ESTIMATE" as const,to:"WON" as const,estimated:"1200.50",actual:"0",reason:"",followUp:"2026-10-10T15:00"};
 it("distinguishes unknown values from zero and clears follow-up on closure",()=>{
  assert.deepEqual(validateOutcome(base),{ok:true,estimated:1200.5,actual:0,reason:null,followUp:null});
  assert.equal(validateOutcome({...base,actual:""}).ok,true);
 });
 it("rejects negative, rounded, infinite and ambiguous monetary inputs",()=>{
  for(const value of ["-1","1.999","1e3","NaN","Infinity","1,000","10000000000"]){assert.equal(validateOutcome({...base,actual:value}).ok,false);}
 });
 it("requires a useful loss reason and validates real calendar dates",()=>{
  assert.equal(validateOutcome({...base,to:"LOST",reason:" "}).ok,false);
  assert.equal(validateOutcome({...base,to:"LOST",reason:"Homeowner deferred the project"}).ok,true);
  assert.equal(validateOutcome({...base,from:"CONTACTED",to:"ESTIMATE",followUp:"2026-02-30T12:00"}).ok,false);
 });
});

describe("Operations alert delivery",()=>{
 const baseEnv={ENABLE_OPERATIONS_ALERTS:"true",RESEND_API_KEY:"test-only",OPERATIONS_ALERT_EMAIL:"hello@example.invalid"};
 const leadId="00000000-0000-4000-8000-000000000002",jobId="00000000-0000-4000-8000-000000000001";
 function fixture(kind='operations_new_lead'){
  const db=migrationDB();
  db.native.exec(`INSERT INTO services(id,name,slug) VALUES('electrical','Electrical','electrical');
INSERT INTO locations(id,name,slug,state) VALUES('florham-park','Florham Park','florham-park','NJ');
INSERT INTO customers(id,full_name,email) VALUES('customer','Homeowner','homeowner@example.invalid');
INSERT INTO leads(id,customer_id,service_id,location_id,project_description,postal_code) VALUES('${leadId}','customer','electrical','florham-park','Please repair the outlets','07932');
INSERT INTO lead_notification_outbox(id,lead_id,kind,public_reference) VALUES('${jobId}','${leadId}','operations_new_lead','A5-TEST');`);
  db.native.prepare("UPDATE lead_notification_outbox SET status='SENT' WHERE kind<>?").run(kind);
  return db;
 }
 const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
 it("never claims or sends while disabled, frozen, staging or misconfigured",async()=>{
  const db=fixture();try{let calls=0;const request=(async()=>{calls++;throw Error("Unexpected request");}) as typeof fetch;
   for(const env of [{},{...baseEnv,DB:db,ENABLE_OPERATIONS_ALERTS:'false'},{...baseEnv,DB:db,A5_WRITE_FREEZE:'true'},{...baseEnv,DB:db,A5_STAGING:'true'}])assert.equal((await processOperationsAlerts(env,request)).enabled,false);
   await assert.rejects(()=>processOperationsAlerts({...baseEnv,DB:db,OPERATIONS_ALERT_EMAIL:""},request));
   await assert.rejects(()=>processOperationsAlerts(baseEnv,request));
   assert.equal(calls,0);assert.equal(db.native.prepare("SELECT status FROM lead_notification_outbox WHERE id=?").all(jobId)[0].status,'PENDING');
  }finally{db.close();}
 });
 it("uses its explicit database, stable idempotency key, service and town",async()=>{
  const db=fixture(),other=migrationDB();try{const request=(async(url,init)=>{
   assert.equal(String(url),'https://api.resend.com/emails');assert.equal(new Headers(init?.headers).get("Idempotency-Key"),`a5-operations-${jobId}`);
   const payload=JSON.parse(String(init?.body));assert.deepEqual(payload.to,[baseEnv.OPERATIONS_ALERT_EMAIL]);assert.match(payload.subject,/Electrical in Florham Park/);assert.match(payload.text,/Service: Electrical\nLocation: Florham Park/);assert.ok(payload.text.includes(`https://www.a5homeservices.com/admin/leads/${leadId}`));assert.match(payload.text,/Sign in with your A5 admin email/);assert.match(payload.text,/save the service and town, then qualify/);assert.doesNotMatch(payload.text,/homeowner@example|Please repair the outlets/);return response({id:"email-test"});
  }) as typeof fetch;
   assert.deepEqual(await withCloudflareEnv({DB:other},()=>processOperationsAlerts({...baseEnv,DB:db},request)),{enabled:true,claimed:1,sent:1,failed:0});
   const saved=db.native.prepare('SELECT * FROM lead_notification_outbox WHERE id=?').all(jobId)[0];assert.equal(saved.status,'SENT');assert.equal(saved.attempts,1);assert.match(String(saved.sent_at),/\.\d{6}Z$/);assert.equal(other.native.prepare('SELECT count(*) n FROM lead_notification_outbox').all()[0].n,0);
  }finally{db.close();other.close();}
 });
 it("records ambiguous delivery as failed and never reclaims it automatically",async()=>{
  const db=fixture();try{let sends=0;const request=(async(url)=>{assert.equal(String(url),'https://api.resend.com/emails');sends++;throw Error('timeout');}) as typeof fetch;
   assert.equal((await processOperationsAlerts({...baseEnv,DB:db},request)).failed,1);
   const saved=db.native.prepare('SELECT status,last_error,attempts FROM lead_notification_outbox WHERE id=?').all(jobId)[0];assert.equal(saved.status,'FAILED');assert.equal(saved.last_error,'delivery_uncertain');assert.equal(saved.attempts,1);
   assert.equal((await processOperationsAlerts({...baseEnv,DB:db},request)).claimed,0);assert.equal(sends,1);
  }finally{db.close();}
 });
 it("fails loudly and preserves SENDING when a successful send cannot be recorded",async()=>{
  const db=fixture();try{db.native.exec("CREATE TRIGGER fail_completion BEFORE UPDATE ON lead_notification_outbox WHEN NEW.status='SENT' BEGIN SELECT RAISE(ABORT,'simulated completion failure'); END;");let sends=0;const request=(async()=>{sends++;return response({id:'sent'});}) as typeof fetch;
   await assert.rejects(()=>processOperationsAlerts({...baseEnv,DB:db},request),/Delivery state update failed/);
   assert.equal(db.native.prepare('SELECT status FROM lead_notification_outbox WHERE id=?').all(jobId)[0].status,'SENDING');assert.equal((await processOperationsAlerts({...baseEnv,DB:db},request)).claimed,0);assert.equal(sends,1);
  }finally{db.close();}
 });
 it("sends a receipt only to the requesting homeowner without an admin link",async()=>{
  const db=fixture('homeowner_receipt');try{let sends=0;const request=(async(url,init)=>{assert.equal(String(url),'https://api.resend.com/emails');sends++;const payload=JSON.parse(String(init?.body));assert.deepEqual(payload.to,['homeowner@example.invalid']);assert.match(payload.text,/electrical in Florham Park/);assert.doesNotMatch(payload.text,/admin\/|opportunity\/|admin email|Cloudflare|qualify/);return response({id:'receipt'});}) as typeof fetch;
   assert.equal((await processOperationsAlerts({...baseEnv,DB:db},request)).sent,1);assert.equal(sends,1);assert.equal(db.native.prepare("SELECT status FROM lead_notification_outbox WHERE kind='homeowner_receipt'").all()[0].status,'SENT');
  }finally{db.close();}
 });
 it("parallel scheduled runners claim each notification once",async()=>{
  const db=fixture();try{db.native.exec("UPDATE lead_notification_outbox SET status='PENDING'");const keys:string[]=[];const request=(async(_url,init)=>{keys.push(new Headers(init?.headers).get('Idempotency-Key')!);await Promise.resolve();return response({id:'delivered'});}) as typeof fetch;
   const results=await Promise.all([processOperationsAlerts({...baseEnv,DB:db},request),processOperationsAlerts({...baseEnv,DB:db},request)]);assert.equal(results.reduce((n,r)=>n+r.sent,0),2);assert.equal(keys.length,2);assert.equal(new Set(keys).size,2);assert.equal(db.native.prepare("SELECT count(*) n FROM lead_notification_outbox WHERE status='SENT' AND attempts=1").all()[0].n,2);
  }finally{db.close();}
 });
});
