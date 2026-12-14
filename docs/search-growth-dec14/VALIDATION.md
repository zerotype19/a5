# Validation — December 14, 2026

Scope: two existing-page refreshes, direct budget-guide links, mobile service-choice collapse and one exact malformed-URL redirect. No new pages, dependencies, schemas, tracking definitions or operational changes.

## Passed before release

- 400 automated tests; full ESLint; TypeScript.
- Next production build using `npm run build -- --webpack`. The default Turbopack build rejects the isolated checkout's external `node_modules` symlink; no framework configuration was changed. CI uses a normal dependency install and the default build.
- Cloudflare/Vinext production build. Generated configuration retains the approved Worker, D1, private R2, Access variables, scheduled tasks and enabled intake flags. Local write-freeze/staging flags are preview-only.
- Independent code review found no blocking findings.
- Independent exact-manifest editorial approval: `EDITORIAL-REVIEW.json`.
- Native D1 plan validation and atomic batch/readback against a disposable local public-content fixture: two changed pages, 58 commands. No customer data used for preview.
- Desktop and 390px mobile page review: appliance price cards, readable source links, Morristown hero and content, no horizontal overflow. The built Worker budget link opens the direct masonry cost guide.
- Request flow: category selection collapses choices; focus moves to Change service; next Tab reaches ZIP. Empty ZIP validation, Change service, Not sure, Continue and Back preserve state. No request submitted in this content task.

Vite dev client navigation was unreliable during preview; the built Worker was checked separately and navigated correctly. Production and live checks remain required; this file alone is not a publication receipt.

Private evidence, before-images, deployment and D1 receipts, live checks and outcome cohort: `/Users/kevinmcgovern/.codex/content-growth/sites/a5/2026-12-14-owner-growth`.
