# Secrets and environment variable names

This file lists **secret and configuration NAMES only**.

Actual values belong in environment configuration (local `.env`, preview/staging secrets, production secrets). Never place credentials in source code, Git, documentation bodies, issues, task specs, AI prompts, or screenshots.

## Cloudflare runtime

| Name | Purpose |
| --- | --- |
| `DB` | Native D1 database binding, configured in Wrangler; no client key |
| `LEAD_UPLOADS` | Private R2 bucket binding; no public bucket or S3 credentials |
| `CF_ACCESS_TEAM_DOMAIN` | Verified Cloudflare Access team issuer |
| `CF_ACCESS_AUD` | Exact Access application's audience |
| `PHOTO_GRANT_SECRET` | Server-only HMAC secret, at least 32 characters, for scoped photo uploads |
| `A5_STAGING` | `true` disables outbound email and marks the staging response non-indexable |
| `A5_WRITE_FREEZE` | `true` blocks mutations and outbound email during a controlled cutover |

Supabase runtime settings (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are retired. Do not set them for the migrated application. The retained historical helper fails closed even when an old environment file is loaded. Preserve original migration evidence and protected recovery material separately; remove old deployed credentials only as part of verified cutover/decommissioning.

See [Access and private storage](migration/AUTH-STORAGE.md) for identity mapping, upload capabilities and optional **time-bounded** legacy grant verification. Legacy verification settings are unnecessary when the write freeze and drain eliminate in-flight old uploads.

## Email (Resend)

| Name | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Resend API key for transactional email |

## Bot protection (Cloudflare Turnstile)

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Turnstile site key (public) |
| `TURNSTILE_SECRET_KEY` | Turnstile secret key (server-only) |

## Analytics (GA4)

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | GA4 measurement ID (public) |

## Feature flags (disabled by default)

| Name | Default | Purpose |
| --- | --- | --- |
| `ENABLE_AI_CLASSIFICATION` | `false` | AI request classification |
| `ENABLE_VENDOR_SCORING` | `false` | Vendor scoring |
| `ENABLE_SMS` | `false` | SMS communications |
| `ENABLE_AUTOMATIC_ROUTING` | `false` | Automatic vendor routing |
| `ENABLE_LEAD_REASSIGNMENT` | `false` | Manual release of unanswered assignments in A5 Operations. Enabled in production independently of network follow-up. |
| `ENABLE_PROGRAMMATIC_PUBLISHING` | `false` | Programmatic content publishing |

## Build-time public values vs runtime secrets

`NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `NEXT_PUBLIC_GA_MEASUREMENT_ID` are read while `vite build` runs and inlined into the Worker bundle. Set them in the build environment for the target being deployed. A preview build must not be promoted to production.

`PHOTO_GRANT_SECRET`, `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY` are Worker secrets. Wrangler stores them for the Worker. They are not build inputs and must not appear in client assets.

## If a credential is exposed

```text
STOP → REVOKE → ROTATE → INVESTIGATE
```

Deleting the exposed text alone is not sufficient.

## Feature flags carried forward from the October rollout

Historical migration names below describe the original schema milestones. Their tables and guards are included in the verified D1 baseline; do not run historical Supabase migrations as a current deployment step.

- ENABLE_LAUNCH_PIPELINE: server flag, default false; requires 20261007170000 migration before true. Applied and enabled in production.
- ENABLE_OPERATIONS_ALERTS: explicit email worker flag, default false; requires delivery verification and a supervised scheduler.
- OPERATIONS_ALERT_EMAIL: private operations notification recipient; configure at runtime, never a public build variable.
- NEXT_PUBLIC_GA_MEASUREMENT_ID: existing public variable; valid G- ID enables the consent UI, not automatic consent. Configure GA4 stream as described in docs/launch/READINESS.md.

Resend and Turnstile settings remain server-only. Staging uses isolated D1/R2 and disabled mail dispatch; never load production recipients into an enabled staging mail runner.

- ENABLE_LEAD_OUTCOMES: default false; enable only after applying `20261007200000_a5_lead_outcomes.sql`. Supports audited outcomes, monetary values and due follow-ups. Disable to roll back UI access without deleting history.

## Vendor self-signup
`ENABLE_VENDOR_SIGNUP=true` enables public submissions and admin signup reads. Default off. Apply `20261008030000_vendor_signup.sql` first. Existing Turnstile configuration and the D1 binding are used; no additional signup credentials.

## Connection network

`ENABLE_NETWORK_FOLLOWUP` defaults false. Apply `20261008050000_network_outcomes.sql` after existing migrations before enabling. It enables acceptance deadlines, manual recovery, permission-recorded transactional check-ins and private feedback. `A5_ACCEPTANCE_HOURS` is an integer 1–72, default 24. Existing offers retain their existing capability expiry. No new secrets or providers. Do not backfill historical consent. No background mail jobs are added.

`ENABLE_VENDOR_PROGRESS` enables accepted-vendor progress reports through existing expiring opportunity links. Independent of `ENABLE_NETWORK_FOLLOWUP`; it does not enable check-in emails. Requires migration 20261008140000.
