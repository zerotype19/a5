import { createHmac, timingSafeEqual } from "node:crypto";
import { isAllowedPhotoMime, MAX_PHOTO_BYTES, MAX_PROJECT_PHOTOS } from "./constants.ts";

export const PHOTO_GRANT_TTL_MS = 15 * 60 * 1000;
export type PhotoGrantSecrets = {
  PHOTO_GRANT_SECRET?: string;
  PHOTO_GRANT_LEGACY_SECRET?: string;
  PHOTO_GRANT_LEGACY_EXPIRES_AT?: string;
};
export type GrantedPhoto = { path: string; mimeType: string; fileSize: number; originalFilename: string };
export type PhotoUploadGrantPayload = {
  v: 1 | 2;
  leadId: string;
  submissionKey: string;
  paths: string[];
  files?: GrantedPhoto[];
  exp: number;
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function environmentSecrets(): PhotoGrantSecrets {
  return { PHOTO_GRANT_SECRET: process.env.PHOTO_GRANT_SECRET, PHOTO_GRANT_LEGACY_SECRET: process.env.PHOTO_GRANT_LEGACY_SECRET, PHOTO_GRANT_LEGACY_EXPIRES_AT: process.env.PHOTO_GRANT_LEGACY_EXPIRES_AT };
}
function signingSecret(secrets: PhotoGrantSecrets): string {
  const value = secrets.PHOTO_GRANT_SECRET?.trim();
  if (!value || value.length < 32) throw new Error("upload_grant_secret_missing");
  return `a5-photo-upload-grant:v2:${value}`;
}
function signature(body: string, key: string): string {
  return createHmac("sha256", key).update(body).digest("base64url");
}
function signatureMatches(body: string, supplied: string, key: string): boolean {
  const expected = Buffer.from(signature(body, key));
  const actual = Buffer.from(supplied);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function decodePayload(body: string): PhotoUploadGrantPayload | null {
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as PhotoUploadGrantPayload;
    if (![1, 2].includes(payload.v) || !uuid.test(payload.leadId) || !uuid.test(payload.submissionKey) || !Number.isFinite(payload.exp) || !Array.isArray(payload.paths) || payload.paths.length < 1 || payload.paths.length > MAX_PROJECT_PHOTOS || new Set(payload.paths).size !== payload.paths.length || payload.paths.some(path => typeof path !== "string" || !new RegExp(`^${payload.leadId}/[a-f0-9-]{36}\\.(jpg|png|webp)$`, "i").test(path))) return null;
    if (payload.v === 2 && (!Array.isArray(payload.files) || payload.files.length !== payload.paths.length || payload.files.some((file, index) => file.path !== payload.paths[index] || !isAllowedPhotoMime(file.mimeType) || !Number.isInteger(file.fileSize) || file.fileSize <= 0 || file.fileSize > MAX_PHOTO_BYTES || typeof file.originalFilename !== "string" || !file.originalFilename.trim() || file.originalFilename.length > 255))) return null;
    return payload;
  } catch { return null; }
}

/** Newly issued capabilities bind the object metadata as well as lead and submission. */
export function issuePhotoUploadGrant(input: { leadId: string; submissionKey: string; files: GrantedPhoto[] }, secrets: PhotoGrantSecrets = environmentSecrets()): string {
  const payload: PhotoUploadGrantPayload = { v: 2, leadId: input.leadId, submissionKey: input.submissionKey, paths: input.files.map(file => file.path), files: input.files, exp: Date.now() + PHOTO_GRANT_TTL_MS };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  if (!decodePayload(body)) throw new Error("upload_grant_payload_invalid");
  return `${body}.${signature(body, signingSecret(secrets))}`;
}

export function verifyPhotoUploadGrant(token: string | null | undefined, expected: { submissionKey: string }, secrets: PhotoGrantSecrets = environmentSecrets(), now = Date.now()):
  | { ok: true; payload: PhotoUploadGrantPayload }
  | { ok: false; reason: string } {
  if (!token || token.length > 16_384) return { ok: false, reason: "missing_grant" };
  const parts = token.split(".");
  if (parts.length !== 2 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return { ok: false, reason: "malformed_grant" };
  const [body, supplied] = parts as [string, string];
  const payload = decodePayload(body);
  if (!payload) return { ok: false, reason: "malformed_grant" };
  if (payload.exp <= now) return { ok: false, reason: "grant_expired" };
  if (payload.submissionKey !== expected.submissionKey) return { ok: false, reason: "grant_mismatch" };
  try {
    let key: string;
    if (payload.v === 2) key = signingSecret(secrets);
    else {
      const deadline = Date.parse(secrets.PHOTO_GRANT_LEGACY_EXPIRES_AT ?? "");
      if (!secrets.PHOTO_GRANT_LEGACY_SECRET || !Number.isFinite(deadline) || now >= deadline || payload.exp > deadline) return { ok: false, reason: "legacy_grant_disabled" };
      key = `a5-photo-upload-grant:v1:${secrets.PHOTO_GRANT_LEGACY_SECRET.trim()}`;
    }
    if (!signatureMatches(body, supplied, key)) return { ok: false, reason: "invalid_grant" };
  } catch { return { ok: false, reason: "grant_misconfigured" }; }
  return { ok: true, payload };
}
