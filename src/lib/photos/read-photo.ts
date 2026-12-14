import { getDatabase } from "../db/client.ts";
import { getCloudflareEnv } from "../cloudflare/context.ts";
import { hashOpportunityToken, isOpportunityToken } from "../opportunity/token.ts";
import { opportunityAccess } from "../opportunity/policy.ts";
import { isAllowedPhotoMime, LEAD_UPLOADS_BUCKET } from "./constants.ts";
import { privatePhotoResponse } from "./r2-upload.ts";

const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
export type PrivatePhotoRecord = { id: string; lead_id: string; storage_bucket: string; storage_path: string; mime_type: string };

export async function loadAdminPhoto(photoId: string): Promise<PrivatePhotoRecord | null> {
  if (!uuid.test(photoId)) return null;
  const db = getDatabase();
  const photo = await db.from("project_photos").select("id,lead_id,storage_bucket,storage_path,mime_type").eq("id", photoId).maybeSingle();
  if (photo.error || !photo.data) return null;
  const lead = await db.from("leads").select("id").eq("id", photo.data.lead_id).is("archived_at", null).maybeSingle();
  return !lead.error && lead.data ? photo.data as unknown as PrivatePhotoRecord : null;
}

/** Re-check acceptance, expiry and revocation on every image request. */
export async function loadOpportunityPhoto(token: string, photoId: string): Promise<PrivatePhotoRecord | null> {
  if (!isOpportunityToken(token) || !uuid.test(photoId)) return null;
  const db = getDatabase();
  const capability = await db.from("assignment_capabilities").select("assignment_id,expires_at,revoked_at").eq("token_hash", hashOpportunityToken(token)).maybeSingle();
  if (capability.error || !capability.data) return null;
  const assignment = await db.from("lead_assignments").select("lead_id,status,acceptance_due_at").eq("id", capability.data.assignment_id).maybeSingle();
  if (assignment.error || !assignment.data || opportunityAccess({ found: true, revoked: capability.data.revoked_at != null, expiresAt: String(capability.data.expires_at), now: new Date().toISOString(), assignmentStatus: String(assignment.data.status), acceptanceDueAt: assignment.data.acceptance_due_at == null ? null : String(assignment.data.acceptance_due_at) }) !== "accepted") return null;
  const photo = await loadAdminPhoto(photoId);
  return photo?.lead_id === assignment.data.lead_id ? photo : null;
}

/** Caller must have authorized the photo through admin identity or accepted capability. */
export async function streamPrivatePhoto(photo: PrivatePhotoRecord | null): Promise<Response> {
  if (!photo || photo.storage_bucket !== LEAD_UPLOADS_BUCKET || !isAllowedPhotoMime(photo.mime_type) || !photo.storage_path.startsWith(`${photo.lead_id}/`) || photo.storage_path.includes("..")) return privatePhotoResponse("Not found", 404);
  const bucket = getCloudflareEnv().LEAD_UPLOADS;
  if (!bucket) return privatePhotoResponse("Photo unavailable", 503);
  const object = await bucket.get(photo.storage_path);
  if (!object) return privatePhotoResponse("Not found", 404);
  return privatePhotoResponse(object.body, 200, { "Content-Type": photo.mime_type, "Content-Length": String(object.size), "Content-Disposition": "inline" });
}
