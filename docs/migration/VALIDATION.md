# Cloudflare migration validation — December 14, 2026

## Completed production migration

A5 is live on Cloudflare Workers, D1, private R2 and Cloudflare Access. Supabase project `hfzzudrukeshkzsqhwsg` (A5Home) was observed **paused** in its dashboard after replacement workflow verification. Resume and backup-download controls remain available. No permanent deletion occurred.

The owner explicitly authorized migration/shutdown, the exact private data/photo destination and Access for the existing administrator. [PR87](https://github.com/zerotype19/a5/pull/87), [PR88](https://github.com/zerotype19/a5/pull/88) and [PR89](https://github.com/zerotype19/a5/pull/89) are merged. Runtime source revision: `e7d631e00a25d1ff78d16e3a2667eb99a1285f0b`. Live Worker version after removal of the obsolete Supabase credential: `3439be6d-c949-416f-8760-bc17d40b651f`.

## Data and recovery

- Final source snapshot at 17:52:47 UTC and independent destination export reconcile every normalized field across 27 application/identity tables: **33,743 records**, zero source delta, zero target conflicts. Historical SENT notification states were preserved.
- All **25 original private photo objects**, totaling 2,486,633 bytes, match source metadata and independently downloaded R2 SHA-256 checksums. This includes two unreferenced source uploads, which were retained.
- Source mutations and email dispatch were frozen; old photo grants drained for at least 15 minutes. A bucket-specific source trigger prevented writes through older signed upload URLs while preserving reads. Final database and storage inventories remained unchanged.
- Encrypted source database/photo archives decrypt and verify. An isolated PostgreSQL 16.14 recovery clone replayed all 19 historical migrations and reconciled all records with both operational triggers enabled. Auth/Storage used minimal local stubs. Keys and recovery evidence remain separately protected outside Git.
- Recovery after new Cloudflare writes requires a fresh D1/R2 export and reconciliation before restoring the old runtime. Code rollback alone is insufficient. The exact source-storage freeze rollback is retained privately.

## Runtime and live workflow checks

- The existing owner signed in through the actual Cloudflare Access application. Overview, queue, vendors and acquisition work with the preserved active admin identity. Authenticated admin access still works after Supabase pause and credential removal.
- Both an original imported photo and the new owner-only QA photo rendered through authorized R2 routes. The archived QA photo subsequently returned Not found.
- The owner submitted the controlled request through real Turnstile. Intake, photo attachment, queue priority, service/town classification, qualification, eligible-vendor filtering and assignment succeeded. The electrical/Florham Park list included Zo Electric.
- Homeowner receipt, internal alert and owner-only vendor assignment notification each reached SENT once. This proves provider acceptance recorded by the application, not independently observed inbox arrival. No real vendor was contacted.
- The exact QA lead/vendor were archived with audit history retained; the synthetic assignment was cancelled and capability revoked. Customer/photo/delivery history remains retained. The normal queue returned to its two original items. Historical fixtures and real records were not opportunistically removed.
- Native remote D1 regression covered concurrent intake/assignment, coverage rejection, acceptance/progress deduplication, notification/outbox no-replay and failed-batch rollback. Vendor acceptance/progress were not repeated through the owner's emailed link in the final browser smoke.
- All 350 sitemap pages passed HTTP/content, canonical and indexability checks; the URL set, titles and H1s were preserved. Navigation and service request destinations passed. Initial crawl rate limits recovered on paced retries. A smaller post-pause check is recorded separately.
- All 396 tests, lint, TypeScript, Next and Vinext builds passed. Exact runtime CI passed. No Supabase reference remains in the built runtime. Historical release scripts fail closed; current content publishing uses the reviewed, revision-guarded D1 path.

## Deployment and security

Production writes are enabled, staging mode is off and only the existing five-minute scheduled dispatcher runs. Resend and Turnstile remain unchanged. R2 has no public development URL, custom domain or CORS access. Access permits only the approved existing administrator for 24-hour sessions; application allowlist checks remain required.

The obsolete deployed `SUPABASE_SERVICE_ROLE_KEY` was removed. Remaining Worker secret names are `PHOTO_GRANT_SECRET`, `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY`. The source Supabase project remains paused with recovery material preserved.

The frozen admin check exposed an unsupported `redirect: "error"` fetch option on the pinned Cloudflare compatibility date. Manual redirect handling with explicit rejection fixed it while retaining issuer, audience, expiry and signature checks. Native workerd verified valid/forged JWT behavior and that redirected key requests are never followed. Trusted Request-URL scope also prevents admin actions from running on public paths or alternate production hosts.

## Evidence and limits

Private receipts and backups: `/Users/kevinmcgovern/.codex/a5-migration/2026-12-14/`. Begin with `final-receipt.json`, `retirement-receipt.json`, `final-data-signoff.json`, `owner-smoke-archive-final-v2/apply-receipt.json` and the post-cutover verification/backup receipts. Earlier checkpoints remain historical evidence and must not be replayed as unfinished work.

Backups are encrypted local copies; no off-machine backup was created. This release proves migration/workflow behavior, not increased traffic, lead volume or measured performance improvements. No content, URLs, analytics definitions, matching model, pricing, spending or outreach changed. Existing search/conversion cohorts and the deferred paid-acquisition draft remain separate.
