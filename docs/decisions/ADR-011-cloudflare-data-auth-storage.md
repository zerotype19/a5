# ADR-011: Cloudflare D1, R2 and Access

- **Status:** Accepted by owner; production migration and reversible Supabase pause verified December 14, 2026
- **Date:** 2026-12-14
- **Owner decision:** “we need to transition off supabase to cloudflare. please migrate off and shut supabase off”. The owner subsequently approved the exact private-data/photo destination and Access login replacement for the existing administrator.

## Decision

Move A5's canonical relational data to native Cloudflare D1; private homeowner photos to private R2; administrator identity verification to Cloudflare Access plus the preserved `admin_users.active` allowlist. This supersedes ADR-001 and ADR-004 on datastore/storage and the Supabase Auth portion of the admin specification. Preserve Next.js/Vinext, public URLs, content, attribution, lead workflow, vendor coverage, Resend and Turnstile.

D1 has no PostgreSQL RLS or stored procedures. The server-only binding, an allowlisted public content reader with explicit publication predicates, cryptographically verified Access identity, active admin checks, capability checks and guarded atomic batches replace those boundaries. Historical administrator UUIDs remain intact. Access does not automatically enroll users. R2 has no public bucket URL; every private read reauthorizes the administrator or accepted vendor capability.

All records, nulls, IDs, microsecond timestamps, JSON, exact stored decimal amounts, assignment/notification history and private object paths are preserved. Historical fixtures are not opportunistically deleted during migration. Live assignment coverage and homeowner receipt trigger behavior remain enabled.

## Release and retirement

Record encrypted source backups and full-row/photo checksum receipts privately. Verify restore, destination reconciliation, public pages, intake, assignment/notification deduplication, Access and private photos before cutover. Freeze source writes and delivery, drain expiring upload grants, reconcile a final snapshot and ensure only the new runner can send. The source remains available until this verification is complete. Prefer reversible Supabase pause over immediate permanent deletion. Record the observed retirement state; do not label preparation as retirement.

Post-cutover rollback requires a fresh D1 export and replay of new records, notification states and photos before restoring the previous runtime. Reverting code alone is insufficient. Recovery tools never replay automatically. Old Supabase publishing paths fail closed; future content uses a target-checked, revision-guarded D1 release with backup/readback receipts.

No new product claims, matching model, analytics definitions, outreach or paid acquisition are authorized by this migration.

## Verified release

Production verification, exact revisions, retirement evidence and validation limits are recorded in [migration validation](../migration/VALIDATION.md). The source project is paused; restoration requires reconciliation of post-cutover data.
