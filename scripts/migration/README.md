# A5 database migration and recovery

These tools operate on private local snapshots. They never contact Supabase, provision resources, execute remote D1 writes, or send email. Keep snapshots, generated SQL, SQLite restores, manifests, and receipts outside Git under the private migration directory. They contain customer details and private capability hashes.

## Source snapshot

Export all 26 public application tables in one repeatable-read transaction while the final source is write-frozen. Every row must contain every live column, including explicit nulls. The importer rejects missing/unknown tables or columns rather than silently discarding data. Include all historical auth user IDs (not only active admins), storage buckets, and full storage object metadata.

Accepted wrapper:

```json
{
  "format": "a5-postgres-snapshot-v1",
  "project": "hfzzudrukeshkzsqhwsg",
  "captured_at": "2026-12-14T12:00:00.000000Z",
  "tables": { "services": [], "locations": [], "...all 26 table names...": [] },
  "admin_identities": [{ "user_id": "stable UUID", "email": "...", "email_normalized": "...", "access_subject": null }],
  "storage_objects": [],
  "storage_buckets": []
}
```

The equivalent `source_project_ref` plus `auth_identities: [{id,email,created_at?}]` wrapper is also accepted. No auth passwords or sessions are imported into D1. Historical actor UUIDs remain unchanged; the Access identity mapping is separate from the active admin allowlist.

## Prepare and validate

```sh
python3 scripts/migration/snapshot_to_d1.py --snapshot /private/path/snapshot.json --output /private/path/new-restore
```

This creates mode-0600 `data.sql`, `restored.sqlite`, `receipt.json`, and `storage-manifest.json` in a new mode-0700 directory. It preserves UUIDs, nulls, booleans, JSON number precision, microsecond UTC timestamps, fixed two-decimal currency, assignment history, capability hashes, notification delivery states/attempts, photo paths, and the published/indexable distinction. It verifies every restored row by a deterministic per-table checksum, all foreign keys, SQLite integrity, and photo references/metadata sizes. **Photo bytes require separate R2 transfer and SHA-256 verification.**

No seeds are added. Unknown schema drift, missing photo objects, conflicting primary/unique keys, invalid enum values, and invalid constrained data stop preparation. Rows exceeding the conservative 95 KB SQL statement ceiling stop instead of being truncated. A bound import would be required for such a row.

## Initial destination import order

Use a verified, empty destination and keep writers/notification runners disabled throughout:

1. Execute `migrations/d1/0001_initial.sql`.
2. Import the prepared `data.sql` from the final frozen snapshot.
3. Execute `migrations/d1/0002_operational_guards.sql`.
4. Export the destination with the existing Wrangler pipeline and reconcile its rows against the receipt.
5. Verify R2 bytes, Access allowlist/authentication, intake, admin transactions, old capability links, protected photos, and notification idempotency before enabling writers.

Do not run both migration files before loading historical assignments: present-day vendor status/coverage may differ from the conditions at an old assignment. The two operational triggers were both enabled in the live PostgreSQL inventory on December 14. Installing them only after the import also prevents historical outbox rows from generating new receipts. Do not replay a partial import over nonempty tables or reset SENT/SENDING/uncertain notifications. Investigate, discard the unused incomplete destination safely, and restore to a clean target.

D1 does not implement PostgreSQL RLS or stored procedures. The server-only binding and explicit published-content/admin checks protect access; atomic guarded D1 batches replace the SQL functions. `admin_identities` contains historical identities, while `admin_users.active` remains the authorization allowlist. Email normalization is indexed but not unique: authentication must reject ambiguous mappings.

## Reconcile a D1 export and prepare rollback

Export D1 through the existing authenticated Wrangler pipeline into a private SQL file, then:

```sh
python3 scripts/migration/d1_to_snapshot.py --sql /private/path/d1-export.sql --storage-manifest /private/path/storage-manifest.json --expected-receipt /private/path/receipt.json --output /private/path/new-reconciliation
```

Before cutover, `--expected-receipt` requires every table count/checksum to match. After legitimate live writes, omit that old receipt and capture a fresh frozen snapshot instead. The exporter validates foreign keys/integrity, proves a second normalized restore, preserves the exact D1 Access mapping separately, and exports a source-compatible snapshot.

For a rollback contingency add `--postgres-replay`. This only **writes** a private `rollback-postgres.sql`; it never executes it. That SQL requires frozen writers, the original PostgreSQL schema/functions, and all historical `auth.users` IDs. In one transaction it locks the 26 application tables, checks auth identities, temporarily disables the two insert triggers, replaces those application rows, and restores the enabled triggers. It does not mutate auth, reset email states, or send messages. Test replay on a restored clone before any production rollback. A post-cutover rollback also needs all new photo bytes copied back and a verified application release; reverting the Worker alone would lose new D1 writes.

## Encrypted backup and verified recovery

```sh
python3 scripts/migration/encrypt_backup.py --file /private/path/snapshot.json --file /private/path/live-inventory.json --file /private/path/restored.sqlite --output /private/backups/backup.tar.gz.enc --key-file /separate/private/keys/backup.key.json
python3 scripts/migration/decrypt_backup.py --backup /private/backups/backup.tar.gz.enc --key-file /separate/private/keys/backup.key.json --receipt /private/backups/backup.tar.gz.enc.receipt.json --output /private/path/new-recovery
```

Encryption uses installed OpenSSL AES-256-CBC with PBKDF2-SHA256 (600,000 iterations) plus independent HMAC-SHA256 authentication. The key is mode 0600 in a separate directory. Backup creation decrypts and verifies every archive member; recovery authenticates before decryption and refuses unsafe members or existing output paths. A local encrypted archive is not an off-machine backup. Preserve both the key and authenticated receipt in the recovery record.

## Tests

`python3 scripts/migration/test_snapshot.py` runs the schema/restore/guard tests. `npm test` includes them through `tests/d1/migration.test.ts`. The baseline and both trigger definitions also compile successfully with the installed Wrangler local D1 engine. The actual generated PostgreSQL replay also passed against all 19 source migrations in an isolated PostgreSQL 16.14 clone on December 14: all 33,743 application/identity rows matched normalized checksums and both operational triggers were enabled afterward. The clone used a private Unix socket with TCP disabled and was stopped and removed. Auth and Storage were minimal local schema stubs; no live database was contacted.

## Future editorial releases on D1

Apply `0003_content_releases.sql` after the data migration. Future content releases use `scripts/release-d1-content.ts`; the historical `release-seo-content.ts` entry point delegates to it. Older one-off Supabase release scripts are historical artifacts and must not be used to publish after cutover.

```sh
node --experimental-strip-types scripts/release-d1-content.ts --manifest /path/publication.json --review /path/review.json
node --experimental-strip-types scripts/release-d1-content.ts --manifest /path/publication.json --review /path/review.json --apply
node --experimental-strip-types scripts/release-d1-content.ts --manifest /path/publication.json --review /path/review.json --reconcile
```

Dry-run is the default. The review file's `sha256` must match the exact manifest bytes. A review marked `allow_apply: false` is a dry-run fixture and cannot publish. Existing editorial review/research/layout rules still apply; a matching hash does not grant new publishing authority.

The canonical manifest accepts `expected: [{id,updated_at}]`, `updates: [{id,fields}]`, full-record `inserts`, `sources`, `sourceLinks`, `relationships`, and optional `problems`/`problemServices`. Existing `pages`/`patches` (`expected_updated_at`) and full-record `updates` (baseline `updated_at`) formats are accepted. All new pages supply the complete authored content record. Updates cannot silently change slug/type URL identity. Review/source dates and pricing provenance remain authored values; only the write revision is refreshed. The publication gate checks source attachments, cost provenance, published relationship endpoints and internal content links.

The CLI pins the verified A5 Cloudflare account/database and uses installed Wrangler authentication with a remote D1 binding. One native `db.batch` atomically records the manifest hash, asserts every baseline field of touched pages and referenced sources, inserts/updates the content, and attaches links. No operational table is writable through this path. A durable `_content_releases` row prevents duplicate publication even if local receipts are lost. Private before-images, intent and verified readback receipts default to `~/.codex/a5-content-releases/<manifest hash>/`; use `--state-dir` for a different private location. An uncertain request is reconciled read-only, never automatically replayed.

The actual D1 destination passed a native remote dry-run on December 14, with a fixture explicitly forbidding publication. Additional tests prove that a concurrent content change with an unchanged timestamp rolls back the entire release, duplicate manifests cannot publish twice, and source/link additions commit with their page. Live content was unchanged by this validation.

## Photo transfer verification

`photo_manifest.py --snapshot <snapshot> --files <download directory> --output <new manifest> --bucket a5-lead-uploads` checks every downloaded object against source ETag MD5, both byte-size fields, and the matching photo row when present. It computes SHA-256 and preserves unreferenced private uploads, flagging them without deleting them. The private manifest includes native Wrangler put/get argument arrays. It performs no external operations itself.

After authorized upload, download each exact key and run `photo_manifest.py --verify-manifest <manifest> --files <verification download directory> --output <new verification receipt>`. All keys must exist with identical SHA-256 and size. Keep `r2.dev` disabled, no public custom domain and no bucket CORS rules; photo access is through the authorized Worker routes.


To repeat the isolated PostgreSQL data recovery check (installed `pg_config`, `initdb`, `pg_ctl`, and `psql` required):

```sh
python3 scripts/migration/test_postgres_rollback.py --snapshot /private/path/reverse-export/snapshot.json --replay /private/path/reverse-export/rollback-postgres.sql --output /private/path/new-postgres-recovery-test
```

The content publisher also guards existing source-link edges, problem/service mappings, and published pages referenced by RICH_TEXT links inside its transaction. Concurrent removal/unpublishing tests verify that the entire release, including its durable receipt, rolls back.
