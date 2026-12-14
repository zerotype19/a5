# A5 Home Services — historical Supabase schema

Retained migration evidence from the former PostgreSQL implementation. The December 14 migration source uses Cloudflare D1/R2/Access. These SQL files remain unchanged for parity tests and recovery; they are not the current deployment path. See [the D1 migration tools](../scripts/migration/README.md).

## Layout

```text
supabase/
  config.toml          # local project config scaffold
  migrations/          # approved SQL migrations only
  .gitignore
```

## Migrations

| Migration | Task | Notes |
| --- | --- | --- |
| `20260923140000_a5_001_core_operational_schema.sql` | A5-001 | Core entities + RLS deny-all; see [`docs/migrations/A5-001-core-operational-schema.md`](../docs/migrations/A5-001-core-operational-schema.md) |
| `20260923150000_a5_003a_intake_schema_compat.sql` | A5-003A | Intake compatibility (nullable service/location, postal_code, text contact, service_selection_status); see [`docs/migrations/A5-003A-intake-schema-compat.md`](../docs/migrations/A5-003A-intake-schema-compat.md) |
| `20260923160000_a5_004_submit_project_request_rpc.sql` | A5-004 | Atomic submit RPC + submission_key |
| `20260923170000_a5_005_project_photos_storage.sql` | A5-005 | Private project photos |
| `20260923180000_a5_006_admin_users.sql` | A5-006 | Admin allowlist |
| `20260923190000_a5_g001_authority_content_schema.sql` | A5-G001 | Authority/content registry + RLS published-only public read; see [`docs/migrations/A5-G001-authority-content-schema.md`](../docs/migrations/A5-G001-authority-content-schema.md) |
| `20260923200000_a5_007_lead_operations.sql` | A5-007 | Notes, actor audit, atomic transitions, classification RPCs; see [`docs/migrations/A5-007-lead-operations.md`](../docs/migrations/A5-007-lead-operations.md) |
| `20260923210000_a5_008_vendor_assignment.sql` | A5-008 | Vendors, coverage, manual assignment RPC; see [`docs/migrations/A5-008-vendor-assignment.md`](../docs/migrations/A5-008-vendor-assignment.md) |
| `20260930023000_a5_009_vendor_email.sql` | A5-009 | Vendor email capability and Accept / Pass |
| `20260930150000_first_landing_page.sql` | — | Persist `leads.first_landing_page` on submit; see [`docs/migrations/first-landing-page.md`](../docs/migrations/first-landing-page.md) |

Seed (separate from migration): `seeds/a5_g001_authority_fixtures.sql` — five DRAFT proof fixtures only.

Do not apply these historical migrations to the source live project during migration or after retirement. Any recovery replay must follow the verified migration/recovery plan.

## Local notes

- Product schema begins with A5-001 (Customer, Lead, Service, Location, LeadStatusEvent).
- A5-003A amends leads for intake compatibility: nullable `service_id` / `location_id`, `postal_code`, `service_selection_status`, and preferred contact `text`.
- Public site registries in `/config` remain the application source for approved services/locations; DB seeds mirror them for FK integrity.
- `@supabase/supabase-js` is not required for schema verification (static migration/registry tests).
