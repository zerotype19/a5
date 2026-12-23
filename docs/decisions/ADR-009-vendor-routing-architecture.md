# ADR-009: Vendor routing architecture

- **Status:** Accepted (locked)
- **Date:** 2026-09-23

## Context

A5 coordinates local service providers. MVP must learn marketplace behavior before automation.

## Decision

- MVP routing is **intentionally manual**.
- Eligibility = service match + geography match + vendor `ACTIVE` + vendor accepting leads.
- Then: **owner selects vendor**.
- Assignment is modeled as `LeadAssignment` (history-preserving), not only `lead.vendor_id`.
- Do not build AI routing, predictive matching, or automatic contractor selection in MVP.

## Consequences

- `ENABLE_AUTOMATIC_ROUTING` remains `false` unless explicitly approved later.
- Only `ACTIVE` vendors may receive leads.
- MVP leads are free — no payments/billing in MVP.

## Amendment — 2026-09-29 owner lock

Fulfillment is the production priority ahead of the next content batch.

- Vendor lifecycle is `DISCOVERED` → `APPROVED` → `ACTIVE`, with `PAUSED` and `INACTIVE` for operations. No recruiting CRM.
- Candidates enter through a CSV import. Columns are `business_name`, `contact_name`, `phone`, `email`, `website`, `services`, `locations`, `source`, `source_url`, `discovery_notes`.
- Services and locations must match the approved registries. Unknown values are rejected.
- Import creates `DISCOVERED` vendors with `accepting_leads = false`. Import never activates a vendor.
- There is no in-app Google scraper. Public ratings are not an A5 score.
- Email Accept/Pass (A5-009) is the vendor response. There is no vendor portal.
- A vendor email is a delivery attempt. It does not roll back a successful assignment.
- The raw opportunity token is emailed once. The database stores only its SHA-256 hash. Links expire after 72 hours. A retry revokes older hashes for that assignment.
- Accept and Pass are POST actions on `/opportunity/{token}`. They are one transaction and return the lead to QUALIFIED on pass. A vendor who passed is not assigned that lead again.

## Reconciliation — later September 30 owner-approved open assignment

The September 30 `20260930180000_open_vendor_assignment.sql` migration and matching application eligibility rule supersede the earlier ACTIVE/accepting/service/geography assignment gates above. An operator may manually select a vendor; a vendor who already passed that lead remains excluded. Coverage and status are evidence for the operator to review, not enforced eligibility gates. The October 7 operations work preserves that released behavior. Automatic routing stays disabled, imports do not activate vendors, and verified fulfillment readiness is a separate operating obligation.

## October 8 owner clarification — free lead forwarding

The owner explicitly confirmed that A5 currently forwards free leads without prior vendor confirmation or capacity/availability checks. These are not onboarding, assignment, content publication or geographic expansion gates. This clarification supersedes contrary readiness requirements in earlier plans. Public business emails may be used; source research is not represented as consent, vetting, verified credentials or guaranteed service.

Vendors without a usable business email are marked INACTIVE, with accepting_leads=false, until an address is located. Admin saves/imports enforce this state. Missing-email inactive vendors stay in the research queue. After adding an email, the operator may set Active; no capacity confirmation is required. The admin selector and assignment action require a usable email to prevent creating an undeliverable new handoff. Other open-assignment rules and per-lead Accept/Pass behavior remain unchanged; pass exclusion, delivery failures, token privacy and audit history remain intact. The system does not silently mark a forwarded lead accepted or completed.

The operational queue prioritizes review, assignment, email delivery failures and explicitly scheduled follow-ups. A sourced email or DISCOVERED status does not by itself create a confirmation task. No new recruitment campaign, automatic assignment, billing or mass-send action is authorized by this clarification.

## October 8 owner request — vendor self-signup

The owner requested a public vendor signup page with service and geographic selection aligned to the existing database. Private `vendor_signups` records supplement CSV sourcing. An operator reviews and creates a DISCOVERED vendor with canonical coverage, links an existing record without overwriting it, or dismisses the submission. Signup requires email and explicit project-email permission. This is data-integrity review, not capacity/availability confirmation. No vendor login, billing, automatic activation, assignment or outbound messages are introduced. County selection expands to current municipality IDs; all selected services apply to all selected towns under the existing independent coverage mappings, with exceptions retained as operator notes.

## October 8 owner authorization — connection network and outcome loop

The owner approved network branding, a limited preview before per-opportunity acceptance, acceptance deadlines with operator-controlled fallback, customer outcome check-ins, reviews and evidence-based priority suggestions. This supersedes the earlier informational-only expired-link treatment: an expired unanswered opportunity now creates a fallback task. Manual selection, free leads and no advance availability/onboarding confirmation remain. Only controlled service, municipality and timing appear before acceptance; raw descriptions, photos and contact details require acceptance. Reported contact, reported completion and A5-recorded lifecycle outcomes remain separate facts. Ratings require homeowner-reported completed work on an accepted assignment; no response is unknown. Reviews and provider feedback are private initially, with dispute controls. Ranking suggestions never auto-assign. Recovery after acceptance requires recorded homeowner permission and revokes old secure access; it cannot retract information already seen by a provider.

## October 8 live owner test — matching and vendor progress

Owner now requires the assignment selector to show only ACTIVE vendors with a usable email matching both service and town; this supersedes the open service/geography/status selection above. No availability/capacity gate is restored. Owner explicitly authorizes setting existing real businesses with usable email Active. Selection remains manual and pass exclusions remain.

Owner also authorizes vendor-reported contact, estimate, scheduling, completion, disqualification and unreachable-customer updates on an accepted opportunity's existing private link. Reports preserve history and do not automatically change the lead lifecycle, verify fulfillment, award ratings, or send follow-up emails. Separate ENABLE_VENDOR_PROGRESS controls this feature; ENABLE_NETWORK_FOLLOWUP remains false.

## December 23 owner decision — unanswered requests

After 24 hours from a successful vendor notification, flag an unanswered request for review. An authenticated operator may release an unanswered assignment before or after link expiry. Revoke the previous access, record the cancellation and return the lead to Qualified in one transaction. Only the operator chooses and emails the next vendor. The 24-hour reminder leaves the original link and assignment intact until an operator acts or the link expires. Existing protections for accepted leads and exclusions for vendors who passed remain in place. This control is independent of network follow-up.
