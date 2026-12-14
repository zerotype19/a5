import assert from "node:assert/strict";
import { test } from "node:test";
import { migrationDB } from "./helpers/d1-sqlite.ts";
import { withCloudflareEnv } from "../src/lib/cloudflare/context.ts";
import { createDatabase } from "../src/lib/db/client.ts";
import { authorizeVerifiedIdentity } from "../src/lib/auth/admin-identity.ts";
import { loadOpportunityPhoto } from "../src/lib/photos/read-photo.ts";
import { completePhotoUploads } from "../src/lib/photos/complete-uploads.ts";
import { preparePhotoUploads } from "../src/lib/photos/prepare-uploads.ts";
import type { R2Bucket } from "../src/lib/db/types.ts";
import { hashOpportunityToken } from "../src/lib/opportunity/token.ts";

const actor = "00000000-0000-4000-8000-000000000001";
const lead = "00000000-0000-4000-8000-000000000002";
const otherLead = "00000000-0000-4000-8000-000000000003";
const photo = "00000000-0000-4000-8000-000000000004";
const otherPhoto = "00000000-0000-4000-8000-000000000005";
const token = "a".repeat(43);
function setup() {
  const db = migrationDB();
  db.native.exec(`
    INSERT INTO admin_identities(user_id,email,email_normalized) VALUES('${actor}','operator@example.test','operator@example.test');
    INSERT INTO admin_users(user_id) VALUES('${actor}');
    INSERT INTO services(id,name,slug) VALUES('electrical','Electrical','electrical');
    INSERT INTO locations(id,name,slug,state) VALUES('florham-park','Florham Park','florham-park','NJ');
    INSERT INTO customers(id,full_name,email) VALUES('customer','Example homeowner','homeowner@example.test');
    INSERT INTO leads(id,customer_id,service_id,location_id,project_description,status,service_selection_status) VALUES('${lead}','customer','electrical','florham-park','Project','QUALIFIED','SELECTED'),('${otherLead}','customer','electrical','florham-park','Other project','QUALIFIED','SELECTED');
    INSERT INTO vendors(id,business_name,status,email) VALUES('vendor','Example vendor','ACTIVE','vendor@example.test');
    INSERT INTO vendor_services(vendor_id,service_id) VALUES('vendor','electrical');
    INSERT INTO vendor_locations(vendor_id,location_id) VALUES('vendor','florham-park');
    INSERT INTO lead_assignments(id,lead_id,vendor_id,assigned_by,status) VALUES('assignment','${lead}','vendor','${actor}','ASSIGNED');
    INSERT INTO project_photos(id,lead_id,storage_path,mime_type,file_size) VALUES('${photo}','${lead}','${lead}/picture.jpg','image/jpeg',4),('${otherPhoto}','${otherLead}','${otherLead}/picture.jpg','image/jpeg',4);
  `);
  db.native.prepare('INSERT INTO assignment_capabilities(assignment_id,token_hash,expires_at) VALUES(?,?,?)').run('assignment', hashOpportunityToken(token), new Date(Date.now() + 60_000).toISOString());
  return db;
}

test("verified Access identity still requires one existing active allowlist actor", async () => {
  const db = setup();
  try {
    const identity = { issuer: "https://a5-test.cloudflareaccess.com", subject: "sub", email: "operator@example.test" };
    const client = createDatabase(db);
    assert.deepEqual(await authorizeVerifiedIdentity(identity, client), { ok: true, userId: actor, email: identity.email });
    db.native.exec("UPDATE admin_users SET active=0");
    assert.deepEqual(await authorizeVerifiedIdentity(identity, client), { ok: false, reason: "inactive" });
    db.native.exec("UPDATE admin_users SET active=1; UPDATE admin_identities SET access_subject='another-subject'");
    assert.deepEqual(await authorizeVerifiedIdentity(identity, client), { ok: false, reason: "forbidden" });
    assert.deepEqual(await authorizeVerifiedIdentity({ ...identity, email: "stranger@example.test" }, client), { ok: false, reason: "forbidden" });
    assert.equal(db.native.prepare('SELECT count(*) n FROM admin_identities').all()[0].n, 1);
    db.native.exec("UPDATE admin_identities SET access_subject=NULL; DELETE FROM admin_users");
    assert.deepEqual(await authorizeVerifiedIdentity(identity, client), { ok: false, reason: "forbidden" });
  } finally { db.close(); }
});

test("R2 photo lookup reveals nothing before acceptance or across lead boundaries, and rechecks revocation", async () => {
  const db = setup();
  try {
    await withCloudflareEnv({ DB: db }, async () => {
      assert.equal(await loadOpportunityPhoto(token, photo), null);
      db.native.exec("UPDATE lead_assignments SET status='ACCEPTED'");
      assert.equal((await loadOpportunityPhoto(token, photo))?.id, photo);
      assert.equal(await loadOpportunityPhoto(token, otherPhoto), null);
      assert.equal(await loadOpportunityPhoto("b".repeat(43), photo), null);
      db.native.exec("UPDATE assignment_capabilities SET revoked_at='2026-01-01T00:00:00.000000Z'");
      assert.equal(await loadOpportunityPhoto(token, photo), null);
      db.native.exec("UPDATE assignment_capabilities SET revoked_at=NULL,expires_at='2000-01-01T00:00:00.000000Z'");
      assert.equal(await loadOpportunityPhoto(token, photo), null);
      db.native.prepare('UPDATE assignment_capabilities SET expires_at=?').run(new Date(Date.now() + 60_000).toISOString());
      db.native.exec("UPDATE leads SET archived_at='2026-01-01T00:00:00.000000Z'");
      assert.equal(await loadOpportunityPhoto(token, photo), null);
    });
  } finally { db.close(); }
});


test("R2 completion trusts stored object metadata and is idempotent without duplicating photos", async () => {
  const db = setup();
  const submissionKey = "00000000-0000-4000-8000-000000000006";
  db.native.prepare('UPDATE leads SET submission_key=? WHERE id=?').run(submissionKey, lead);
  const objects = new Map<string, { size: number; mimeType: string }>();
  const bucket: R2Bucket = {
    get: async () => null, put: async () => null, delete: async () => {},
    async head(key) {
      const object = objects.get(key);
      return object ? { key, size: object.size, etag: "etag", httpEtag: '"etag"', httpMetadata: { contentType: object.mimeType }, writeHttpMetadata() {} } : null;
    },
  };
  const env = { DB: db, LEAD_UPLOADS: bucket, PHOTO_GRANT_SECRET: "test-only-photo-grant-secret-32-characters-long" };
  try {
    await withCloudflareEnv(env, async () => {
      const prepared = await preparePhotoUploads({ submissionKey, files: [{ originalFilename: "project.jpg", mimeType: "image/jpeg", fileSize: 4 }] });
      assert.equal(prepared.success, true);
      if (!prepared.success) throw new Error("prepare failed");
      const slot = prepared.uploads[0];
      assert.match(slot.signedUrl, /^\/api\/photo-uploads\/object\?path=/);
      const input = { submissionKey, grantToken: prepared.grantToken, uploads: [{ ...slot, uploaded: true }] };
      assert.deepEqual(await completePhotoUploads(input), { success: true, attachedCount: 0, failedCount: 1, photoIds: [], orphans: [] });
      objects.set(slot.path, { size: 4, mimeType: "image/png" });
      assert.equal((await completePhotoUploads(input) as { attachedCount: number }).attachedCount, 0);
      objects.set(slot.path, { size: 5, mimeType: "image/jpeg" });
      assert.equal((await completePhotoUploads(input) as { attachedCount: number }).attachedCount, 0);
      objects.set(slot.path, { size: 4, mimeType: "image/jpeg" });
      assert.equal((await completePhotoUploads({ ...input, uploads: [{ ...input.uploads[0], originalFilename: "changed.jpg" }] }) as { attachedCount: number }).attachedCount, 0);
      const first = await completePhotoUploads(input);
      assert.equal(first.success, true);
      if (!first.success) throw new Error("completion failed");
      assert.equal(first.attachedCount, 1);
      assert.equal(first.failedCount, 0);
      assert.deepEqual(await completePhotoUploads(input), first);
      assert.equal(db.native.prepare('SELECT count(*) n FROM project_photos WHERE storage_path=?').all(slot.path)[0]?.n, 1);
      assert.equal(db.native.prepare('SELECT count(*) n FROM leads').all()[0]?.n, 2);
      assert.deepEqual(await completePhotoUploads({ ...input, uploads: [...input.uploads, ...input.uploads] }), { success: false, error: "validation", message: "Too many photos." });
      assert.equal((await completePhotoUploads({ ...input, submissionKey: "00000000-0000-4000-8000-000000000007" })).success, false);
      await withCloudflareEnv({ ...env, A5_WRITE_FREEZE: "true" }, async () => {
        assert.deepEqual(await preparePhotoUploads({ submissionKey, files: [{ originalFilename: "project.jpg", mimeType: "image/jpeg", fileSize: 4 }] }), { success: false, error: "configuration" });
        assert.deepEqual(await completePhotoUploads(input), { success: false, error: "configuration" });
      });
      db.native.prepare("UPDATE leads SET archived_at=? WHERE id=?").run(new Date().toISOString(), lead);
      assert.equal((await completePhotoUploads(input) as { error: string }).error, "not_found");
    });
  } finally { db.close(); }
});
