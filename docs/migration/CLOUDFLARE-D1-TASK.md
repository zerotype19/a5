# Cloudflare migration — owner execution request, December 14, 2026

Owner direction: migrate A5 off Supabase to Cloudflare and shut Supabase off. This supersedes the November planning-only scope and authorizes the necessary datastore/auth/storage migration, tested release and retirement work. Preserve current public content, URLs, operational semantics, stable IDs, history, private photos, existing capability links and email idempotency.

Target: existing Cloudflare Worker plus private D1 and R2; Cloudflare Access identity with the existing application admin allowlist. Keep Resend and Turnstile. No unrelated product, content, tracking, pricing or vendor changes.

Use isolated staging and a final reconciled snapshot. Production remains on Supabase until D1 data, transactional behavior, auth/storage and end-to-end request workflow are verified. Freeze writes and pause the only dispatcher during final copy. Keep an export and tested restore path. Prefer a reversible Supabase pause when retiring; do not permanently delete unrecoverable data through a browser without the required final confirmation.

Private data/backups/evidence remain outside Git at /Users/kevinmcgovern/.codex/a5-migration/2026-12-14. No customer/vendor details, tokens or secrets in committed docs or test fixtures. Staging cannot send messages to real recipients.

Manual notification delivery (`scripts/process-lead-notifications.mjs --send`) must not run during the cutover freeze. The CLI uses local configuration rather than reading deployed Worker flags; set `A5_WRITE_FREEZE=true` in the operator shell throughout the freeze. It refuses both that flag and `A5_STAGING=true` before resolving a remote D1 binding. Resume only the scheduled Worker after reconciliation; manual delivery remains an explicit recovery action.
