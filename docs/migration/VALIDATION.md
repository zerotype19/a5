# Cloudflare migration validation — December 14, 2026

This is a pre-cutover record. Production data still uses Supabase. The owner approved migration, exact private D1/R2 transfers, and Cloudflare Access for the existing administrator. Access has been configured; the owner login verification remains pending.

## Verified

- Live PostgreSQL inventory matches the 26 source application tables and all final function definitions. Both assignment coverage and homeowner receipt triggers are enabled.
- Initial snapshot restores 33,743 rows across the application tables plus historical identity mappings. Foreign keys, integrity, normalized full-row checksums and reverse export/reimport pass.
- The new remote D1 database independently exports the same rows/checksums. No production application binding has switched.
- All 25 private photo objects (2,486,633 bytes), including two unreferenced uploads, match original ETag/size and downloaded R2 SHA-256. R2 public development URL disabled, no custom domains or CORS configuration.
- Encrypted database and photo archives decrypt and verify. Backup keys remain separately stored outside Git. The actual PostgreSQL replay passed in an isolated PostgreSQL 16.14 clone after all 19 source migrations: all 33,743 rows match normalized checksums, and both operational triggers are enabled. Auth and Storage use minimal local stubs; no live PostgreSQL connection was used.
- Preview Worker `a5-cloudflare-preview` version `c1cc675d-26a9-4f4d-b7c5-54795daa7fb2` is write-frozen with no cron/email delivery and an isolated cache. All 350 sitemap URLs return 200 with content, one H1, equivalent canonical and noindex/no-store. Eight representative page texts/titles/headings match production.
- Unauthorized private routes deny access. Five frozen POST checks return 503 before handling. Desktop services and mobile preselected intake layouts inspected.
- Native remote Cloudflare D1 smoke passed concurrent intake/assignment, coverage rejection, acceptance/progress deduplication, notification/outbox no-replay and failed-batch rollback checks. The independent aggregate read matched, no emails were sent, and the temporary synthetic-only database was deleted.
- Independent review of runtime commit `f5af6437737a790c1d4d8f6e68dfa5f7e9163022` found no unresolved code blockers; 73 focused checks passed again. [PR87](https://github.com/zerotype19/a5/pull/87) retains the migration for release review.
- Regression suite: 393 tests passed at this checkpoint; lint, TypeScript, Next and Vinext builds pass. Final exact-revision CI and artifact rebuild remain required before release. Built client/server runtime artifacts contain no Supabase references.
- D1 editorial release CLI performs an exact reviewed-manifest preflight, atomic revision/provenance guards and private readback receipts. Remote dry-run passed without publishing content. Historical Supabase commands fail closed.

## Remaining release gates

1. Complete real administrator Access sign-in, then verify the imported stable identity against the frozen replacement runtime.
2. Review/commit the final revision, complete CI and rebuild the exact artifact.
3. Deploy the prepared reversible maintenance build from production `d7e2af0`; block POSTs, disable cron/email dispatch, drain old photo grants for 15 minutes. No manual notification runner during this window.
4. Export a fresh consistent source snapshot and storage inventory. Reconcile final deltas into D1/R2, export/read back and encrypt the final backup. Do not replay sent email rows.
5. Deploy the migrated production runtime initially frozen. Verify admin, existing data/private photos, public URLs/canonicals/sitemap and intended feature flags. Set a new dedicated photo-grant secret; preserve existing Resend/Turnstile secrets.
6. Enable writes and the single scheduled dispatcher; perform controlled owner-address-only intake/photo/assignment smoke checks and inspect durable state. Archive exactly identified temporary fixtures if any are created.
7. Reversibly pause only Supabase project `hfzzudrukeshkzsqhwsg` after replacement verification. Remove obsolete production Supabase environment credentials; retain secure recovery evidence. Record actual shutdown and live verification, never infer it from deployment success.

The prepared maintenance checkout is `/Users/kevinmcgovern/a5-worktrees/cloudflare-freeze-dec14`; it is not deployed. Private evidence and backups: `/Users/kevinmcgovern/.codex/a5-migration/2026-12-14/`. Raw snapshots, capability hashes, photos, customer records and secret values are excluded from Git.

No new content, URLs, analytics definitions, matching model, spending or outreach is part of this release.

## Cutover in progress

The owner completed Cloudflare Access sign-in and the existing admin overview was observed. The source maintenance build is deployed with all mutation methods blocked and email dispatch disabled. A bucket-scoped write-reject trigger also freezes old signed photo uploads while keeping reads available; exact rollback is private. The first frozen source snapshot matches the initial import/current D1 across every normalized row and all 25 storage objects. A second snapshot after the drain deadline remains required.

A final auth review added trusted Request-URL scope checks before JWT authorization, so admin actions cannot run on a public path or alternate production hostname. The new check preserves the existing admin routes and staging's protected-path requirement. All 395 tests, lint and Next build pass; independent auth-scope review passed. The final exact revision CI, Worker artifact and migrated admin verification follow before unfreezing writes.

The frozen live admin check exposed an unsupported `redirect: "error"` option while fetching Cloudflare signing keys on the pinned September compatibility date. Manual redirect handling with explicit non-success rejection fixes this without weakening issuer, audience, expiry or signature checks. Native workerd reproduced the original TypeError and verified successful key retrieval, valid/forged synthetic JWT behavior, and rejection of redirects without contacting their destinations. Frozen-only diagnostics contain booleans and fixed failure categories, never tokens, claims, cookies or identity values. The owner’s real admin session now opens the migrated overview, work queue, vendors and acquisition screens, and an existing private R2 photo renders through its authorized route. All 396 tests, lint, typecheck, Next and Vinext builds pass. The public live crawl verifies all 350 sitemap pages and 22 navigation/request destinations; initial rate limits were resolved with slower retries.
