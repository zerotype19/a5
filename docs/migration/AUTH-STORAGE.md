# Access and private R2 migration

Owner-directed Cloudflare migration, December 14, 2026. This document describes the implementation; it is not a production verification receipt.

## Admin identity

The browser no longer sends Supabase passwords. Cloudflare Access authenticates `/admin` and `/admin/*`; every existing privileged server action still calls `resolveAdminAccess`. The application validates `Cf-Access-Jwt-Assertion` with the configured team's rotating JWKS, RS256 signature, issuer, application audience, expiry and not-before before looking up an operator. An email header alone grants no access.

Required Worker configuration:

- `CF_ACCESS_TEAM_DOMAIN`: the verified team domain (bare hostname or `https://<team>.cloudflareaccess.com`).
- `CF_ACCESS_AUD`: the exact Access audience for this application's admin surface.
- `DB`: the migrated D1 binding.

`admin_identities.user_id` preserves the historical Supabase UUID. Its `email_normalized` is populated from the original verified auth identity as `lower(trim(email))`; ambiguous email mappings are denied. Optional `access_subject` pins a separately recorded Access subject. Nothing automatically enrolls users, creates allowlist entries or binds subjects on first login. The matching identity also needs an existing `admin_users.active` row. Historical actors remain available even if no longer allowed to sign in.

Logout goes through Cloudflare's `/cdn-cgi/access/logout` with a fixed A5 return destination. Keep the Access policy limited to approved people; do not broaden it to an email domain. Disable or separately protect direct `workers.dev` and preview hosts. Offline JWT verification is not a substitute for the edge's session-revocation checks. Public intake, vendor signup, opportunity and check-in links remain outside the admin Access gate.

## Photos

`LEAD_UPLOADS` is a private R2 binding; do not enable a public R2 domain or `r2.dev` access. Preserve keys and the logical `storage_bucket='lead-uploads'` value during import. Set object `Content-Type` from verified source metadata / `project_photos.mime_type`. Copy checksums and counts are separate migration verification.

The same existing prepare/complete routes remain. Prepare resolves an unarchived lead using the submission capability, validates the metadata and issues a v2 HMAC grant binding lead, submission, generated paths, MIME, size and filename. The browser PUTs to `/api/photo-uploads/object` with the grant in an authorization header. The Worker checks the live lead, bounds the actual body, checks JPEG/PNG/WEBP signatures and requires the authorized size/type. Conditional R2 PUT prevents overwrite. Complete verifies R2 HEAD metadata and attaches only matching objects; retries retain the original row. Partial photo failure does not delete or recreate the lead.

Required secret: `PHOTO_GRANT_SECRET`, at least 32 characters, generated/stored by the deployment operator. No value belongs in Git or client assets.

The former v1 HMAC used the Supabase service-role key. Prefer a write freeze, drain and final object reconciliation so no legacy verification is needed. If a bounded grace period is necessary, set `PHOTO_GRANT_LEGACY_SECRET` to the former raw service-role key and `PHOTO_GRANT_LEGACY_EXPIRES_AT` to a fixed UTC cutoff. The code adds the old v1 prefix internally. Legacy grants can complete existing copied objects only before both their own expiry and the cutoff; they cannot authorize new R2 PUTs. Remove both legacy settings after the cutoff. Newly issued grants never use the legacy key.

Admin image URLs use `/admin/photos/[id]`, with current Access and allowlist authorization on each request. Accepted-vendor image URLs use `/opportunity/[token]/photos/[id]`, which rechecks capability hash, expiry, revocation, assignment acceptance, unarchived lead and photo-to-lead relationship. The existing emailed opportunity token URL remains unchanged. All private image responses are `private, no-store`, `no-referrer`, `nosniff` and excluded from search. No S3 API credentials or presigned URLs are exposed to the browser.

## Verification before cutover

- Active imported operator signs in through the actual Access app; wrong account, inactive/missing actor, wrong issuer/audience, forged/expired JWT and direct-host bypass fail.
- Existing actor UUIDs and note author emails survive import. No password hashes are required for the new authentication path.
- Protected server actions reject an unauthenticated direct POST, including invocation from an unexpected public path; framework origin/CSRF protections remain enabled.
- A controlled request uploads real photos, completes once and remains retry-safe. Oversized, forged-MIME, wrong-path, wrong-submission, expired-grant and overwritten-object attempts fail.
- Old copied images render for an active admin and the correct accepted vendor. Unaccepted, passed, cancelled, expired, revoked and different-lead access fails. Verify actual response/cache headers on the live Worker.
- Staging uses isolated D1/R2 and disabled mail dispatch. A production snapshot in staging does not authorize sending messages to its recipients.
- Preserve capability hashes and expiry timestamps; no token regeneration or email replay merely because storage moved.

Local security checks are in `tests/cloudflare-access.test.ts`, `tests/cloudflare-photos.test.ts` and `tests/cloudflare-private-reads.test.ts`. They include real RSA signatures and the D1 SQLite test adapter; they do not establish that an Access app, bucket or production binding exists.

Official implementation references reviewed: [Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [R2 Worker API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [Access logout](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/).
