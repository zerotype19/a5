import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { issuePhotoUploadGrant, verifyPhotoUploadGrant } from "../src/lib/photos/upload-grant.ts";
import { uploadGrantedPhoto } from "../src/lib/photos/r2-upload.ts";
import type { R2Bucket } from "../src/lib/db/types.ts";

const secrets = { PHOTO_GRANT_SECRET: "test-only-photo-grant-secret-32-characters-long" };
const leadId = "11111111-1111-4111-8111-111111111111";
const submissionKey = "22222222-2222-4222-8222-222222222222";
const path = `${leadId}/33333333-3333-4333-8333-333333333333.jpg`;
const bytes = new Uint8Array([255, 216, 255, 10]);
const file = { path, fileSize: bytes.length, mimeType: "image/jpeg", originalFilename: "project.jpg" };
function grant() { return issuePhotoUploadGrant({ leadId, submissionKey, files: [file] }, secrets); }
function request(token = grant(), options: { path?: string; body?: Uint8Array; type?: string; key?: string; origin?: string } = {}) {
  return new Request(`https://www.a5homeservices.com/api/photo-uploads/object?path=${encodeURIComponent(options.path ?? path)}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "idempotency-key": options.key ?? submissionKey, "content-type": options.type ?? "image/jpeg", origin: options.origin ?? "https://www.a5homeservices.com" }, body: new Uint8Array(options.body ?? bytes).buffer });
}
function storage() {
  const objects = new Map<string, Uint8Array>();
  const bucket: R2Bucket = { get: async () => null, head: async () => null, delete: async () => {}, async put(key, value, options) {
    assert.equal(options?.onlyIf?.etagDoesNotMatch, "*");
    if (objects.has(key)) return null;
    assert.ok(value instanceof Uint8Array);
    objects.set(key, value);
    return { key };
  } };
  return { bucket, objects };
}

describe("R2 upload capability boundary", () => {
  it("accepts only a live submission, authorized path and actual matching image bytes", async () => {
    const { bucket, objects } = storage();
    const result = await uploadGrantedPhoto(request(), { bucket, secrets, leadMatches: async (lead, key) => lead === leadId && key === submissionKey });
    assert.equal(result.status, 204);
    assert.deepEqual(objects.get(path), bytes);
    assert.match(result.headers.get("cache-control") ?? "", /no-store/);
    assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  });
  it("rejects forged or mismatched grants, cross-lead paths and cross-origin writes without touching R2", async () => {
    const { bucket, objects } = storage();
    const token = grant();
    for (const input of [request(`${token}extra`), request(token, { key: "44444444-4444-4444-8444-444444444444" }), request(token, { path: "other-lead/photo.jpg" }), request(token, { origin: "https://attacker.example" })]) {
      assert.equal((await uploadGrantedPhoto(input, { bucket, secrets, leadMatches: async () => true })).status, 403);
    }
    assert.equal((await uploadGrantedPhoto(request(), { bucket, secrets, leadMatches: async () => false })).status, 403);
    assert.equal(objects.size, 0);
  });
  it("rejects spoofed content, size changes and expired capabilities, and prevents overwrite", async () => {
    const { bucket, objects } = storage();
    for (const input of [request(grant(), { type: "image/png" }), request(grant(), { body: new Uint8Array([60, 115, 118, 103]) }), request(grant(), { body: new Uint8Array(20) })]) assert.equal((await uploadGrantedPhoto(input, { bucket, secrets, leadMatches: async () => true })).status, 400);
    assert.equal(objects.size, 0);
    const token = grant();
    assert.equal(verifyPhotoUploadGrant(token, { submissionKey }, secrets, Date.now() + 16 * 60 * 1000).ok, false);
    assert.equal((await uploadGrantedPhoto(request(token), { bucket, secrets, leadMatches: async () => true })).status, 204);
    assert.equal((await uploadGrantedPhoto(request(token), { bucket, secrets, leadMatches: async () => true })).status, 409);
  });
  it("accepts legacy completion grants only inside an explicit bounded grace window; never for new PUTs", async () => {
    const legacyKey = "legacy-test-material";
    const payload = { v: 1, leadId, submissionKey, paths: [path], exp: Date.now() + 60_000 };
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const token = `${body}.${createHmac("sha256", `a5-photo-upload-grant:v1:${legacyKey}`).update(body).digest("base64url")}`;
    const legacy = { ...secrets, PHOTO_GRANT_LEGACY_SECRET: legacyKey, PHOTO_GRANT_LEGACY_EXPIRES_AT: new Date(Date.now() + 120_000).toISOString() };
    assert.equal(verifyPhotoUploadGrant(token, { submissionKey }, secrets).ok, false);
    assert.equal(verifyPhotoUploadGrant(token, { submissionKey }, legacy).ok, true);
    assert.equal(verifyPhotoUploadGrant(token, { submissionKey }, legacy, Date.now() + 121_000).ok, false);
    const { bucket, objects } = storage();
    assert.equal((await uploadGrantedPhoto(request(token), { bucket, secrets: legacy, leadMatches: async () => true })).status, 403);
    assert.equal(objects.size, 0);
  });
});
