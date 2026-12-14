-- A5 PostgreSQL -> Cloudflare D1 baseline. Owner migration authorization: 2026-12-14.
-- Complete application schema through 20261008140000_live_operations.sql.
-- UUIDs remain stable TEXT; timestamps use UTC ISO-8601 with six fractional digits.
-- Fixed decimal values remain canonical two-decimal TEXT, never binary floats.
-- D1 binding is server-only: Cloudflare Access + active admin_users enforce admin access.
-- Public reads must explicitly require PUBLISHED; D1 has no PostgreSQL RLS.
-- No content or operational seed rows: import the verified live snapshot unchanged.
-- RPC transaction logic is implemented in server D1 batches. Operational insert guards
-- are installed by 0002 AFTER restoring historical assignments (current coverage can differ).
PRAGMA foreign_keys=ON;

CREATE TABLE services (
  id text NOT NULL primary key,
  name text not null,
  slug text not null unique,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
) STRICT;

CREATE TABLE locations (
  id text NOT NULL primary key,
  name text not null,
  slug text not null unique,
  state text not null check (state = 'NJ'),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
) STRICT;

CREATE TABLE customers (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  full_name text not null,
  phone text,
  email text,
  preferred_contact_method TEXT CHECK (preferred_contact_method IN ('phone','email','text')),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  updated_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  constraint customers_contact_present check (
    phone is not null or email is not null
  )
) STRICT;

CREATE TABLE admin_identities (
  user_id TEXT NOT NULL PRIMARY KEY,
  email TEXT,
  email_normalized TEXT,
  access_subject TEXT,
  created_at TEXT,
  CHECK((email IS NULL AND email_normalized IS NULL) OR (email IS NOT NULL AND email_normalized IS NOT NULL AND email_normalized=lower(trim(email))))
) STRICT;

CREATE TABLE admin_users (
  user_id TEXT NOT NULL primary key references admin_identities (user_id) on delete cascade,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  active INTEGER CHECK (active IN (0,1)) not null default 1
) STRICT;

CREATE TABLE leads (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  customer_id TEXT not null references customers (id),
  service_id text references services (id),
  location_id text references locations (id),
  project_description text not null,
  urgency text,
  status TEXT CHECK (status IN ('NEW','QUALIFIED','ASSIGNED','ACCEPTED','CONTACTED','ESTIMATE','WON','LOST','INVALID','DUPLICATE','UNSERVICEABLE')) not null default 'NEW',
  estimated_project_value TEXT,
  actual_project_value TEXT,
  first_landing_page text,
  first_referrer text,
  first_utm_source text,
  first_utm_medium text,
  first_utm_campaign text,
  first_utm_content text,
  first_utm_term text,
  first_gclid text,
  first_gbraid text,
  first_wbraid text,
  first_msclkid text,
  first_fbclid text,
  first_touch_at TEXT,
  first_session_id text,
  first_attribution_confidence TEXT CHECK (first_attribution_confidence IN ('KNOWN','PLATFORM_REPORTED','INFERRED','UNKNOWN'))
    not null default 'UNKNOWN',
  last_landing_page text,
  last_referrer text,
  last_utm_source text,
  last_utm_medium text,
  last_utm_campaign text,
  last_utm_content text,
  last_utm_term text,
  last_gclid text,
  last_gbraid text,
  last_wbraid text,
  last_msclkid text,
  last_fbclid text,
  last_touch_at TEXT,
  last_session_id text,
  last_attribution_confidence TEXT CHECK (last_attribution_confidence IN ('KNOWN','PLATFORM_REPORTED','INFERRED','UNKNOWN')),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  updated_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  service_selection_status TEXT CHECK(service_selection_status IN ('SELECTED','NOT_SURE')),
  postal_code TEXT,
  submission_key TEXT UNIQUE,
  contacted_at TEXT,
  estimate_recorded_at TEXT,
  closed_at TEXT,
  loss_reason TEXT,
  follow_up_at TEXT,
  network_consent_version TEXT,
  network_consented_at TEXT,
  checkins_stopped_at TEXT,
  archived_at TEXT,
  CONSTRAINT leads_service_selection_consistency CHECK(service_selection_status IS NULL OR service_selection_status='NOT_SURE' OR (service_selection_status='SELECTED' AND service_id IS NOT NULL)),
  CHECK(estimated_project_value IS NULL OR (length(ltrim(estimated_project_value,'-')) BETWEEN 4 AND 13 AND instr(ltrim(estimated_project_value,'-'),'.')=length(ltrim(estimated_project_value,'-'))-2 AND replace(ltrim(estimated_project_value,'-'),'.','') NOT GLOB '*[^0-9]*' AND estimated_project_value NOT LIKE '--%' AND estimated_project_value NOT LIKE '%-%-' AND substr(ltrim(estimated_project_value,'-'),1,1)<>'.')),
  CHECK(actual_project_value IS NULL OR (length(ltrim(actual_project_value,'-')) BETWEEN 4 AND 13 AND instr(ltrim(actual_project_value,'-'),'.')=length(ltrim(actual_project_value,'-'))-2 AND replace(ltrim(actual_project_value,'-'),'.','') NOT GLOB '*[^0-9]*' AND actual_project_value NOT LIKE '--%' AND actual_project_value NOT LIKE '%-%-' AND substr(ltrim(actual_project_value,'-'),1,1)<>'.'))
) STRICT;

CREATE TABLE lead_status_events (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  lead_id TEXT not null references leads (id),
  from_status TEXT CHECK (from_status IN ('NEW','QUALIFIED','ASSIGNED','ACCEPTED','CONTACTED','ESTIMATE','WON','LOST','INVALID','DUPLICATE','UNSERVICEABLE')),
  to_status TEXT CHECK (to_status IN ('NEW','QUALIFIED','ASSIGNED','ACCEPTED','CONTACTED','ESTIMATE','WON','LOST','INVALID','DUPLICATE','UNSERVICEABLE')) not null,
  event_type text not null,
  occurred_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  note text,
  actor_user_id TEXT REFERENCES admin_identities(user_id),
  constraint lead_status_events_event_type_nonempty check (length(trim(event_type)) > 0)
) STRICT;

CREATE TABLE project_photos (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  lead_id TEXT not null references leads (id),
  storage_bucket text not null default 'lead-uploads',
  storage_path text not null,
  original_filename text,
  mime_type text not null,
  file_size INTEGER not null,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  constraint project_photos_bucket_nonempty check (length(trim(storage_bucket)) > 0),
  constraint project_photos_path_nonempty check (length(trim(storage_path)) > 0),
  constraint project_photos_mime_nonempty check (length(trim(mime_type)) > 0),
  constraint project_photos_file_size_positive check (file_size > 0),
  constraint project_photos_bucket_path_unique unique (storage_bucket, storage_path)
) STRICT;

CREATE TABLE problems (
  id text NOT NULL primary key,
  slug text not null unique,
  name text not null,
  description text not null default '',
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  constraint problems_slug_format check (length(slug)>0 AND slug NOT GLOB '*[^a-z0-9-]*' AND substr(slug,1,1)<>'-' AND substr(slug,-1)<>'-' AND instr(slug,'--')=0)
) STRICT;

CREATE TABLE problem_services (
  problem_id text not null references problems (id) on delete cascade,
  service_id text not null references services (id),
  primary key (problem_id, service_id)
) STRICT;

CREATE TABLE sources (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  title text not null,
  url text not null,
  publisher text,
  source_type TEXT CHECK (source_type IN ('GOVERNMENT','MANUFACTURER','INDUSTRY','A5_FIRST_PARTY','OTHER')) not null,
  retrieved_at TEXT,
  reviewed_at TEXT,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  constraint sources_url_http check (
    (lower(url) LIKE 'http://%' OR lower(url) LIKE 'https://%')
  )
) STRICT;

CREATE TABLE content_pages (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  slug text not null,
  page_type TEXT CHECK (page_type IN ('SERVICE','LOCATION','SERVICE_LOCATION','PROBLEM','GUIDE','COST_GUIDE','COMPARISON','PROJECT','CORE')) not null,
  title text not null,
  meta_title text,
  meta_description text,
  h1 text not null,
  primary_service_id text references services (id),
  primary_location_id text references locations (id),
  primary_problem_id text references problems (id),
  primary_question text,
  direct_answer text,
  sections TEXT not null default '[]',
  status TEXT CHECK (status IN ('IDEA','DRAFT','REVIEW','APPROVED','PUBLISHED','ARCHIVED')) not null default 'DRAFT',
  indexable INTEGER CHECK (indexable IN (0,1)) not null default 0,
  ai_assisted INTEGER CHECK (ai_assisted IN (0,1)) not null default 0,
  created_by text,
  reviewed_by text,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  updated_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  reviewed_at TEXT,
  published_at TEXT,
  last_reviewed_at TEXT,
  cost_methodology text,
  cost_geography text,
  public_project_approved INTEGER CHECK (public_project_approved IN (0,1)) not null default 0,
  constraint content_pages_slug_format check (length(slug)>0 AND slug NOT GLOB '*[^a-z0-9-]*' AND substr(slug,1,1)<>'-' AND substr(slug,-1)<>'-' AND instr(slug,'--')=0),
  constraint content_pages_indexable_published check (
    indexable = 0 or status = 'PUBLISHED'
  ),
  constraint content_pages_type_slug_unique unique (page_type, slug),
  CHECK(json_valid(sections))
) STRICT;

CREATE TABLE content_sources (
  content_page_id TEXT not null references content_pages (id) on delete cascade,
  source_id TEXT not null references sources (id) on delete cascade,
  relationship_type TEXT CHECK (relationship_type IN ('SUPPORTS','BACKGROUND','REGULATORY','COST_INPUT')) not null,
  primary key (content_page_id, source_id, relationship_type)
) STRICT;

CREATE TABLE content_relationships (
  from_page_id TEXT not null references content_pages (id) on delete cascade,
  to_page_id TEXT not null references content_pages (id) on delete cascade,
  relationship_type TEXT CHECK (relationship_type IN ('RELATED','PARENT','SUPPORTING_GUIDE','COMPARISON','COST_GUIDE','LOCAL_VARIANT')) not null,
  primary key (from_page_id, to_page_id, relationship_type),
  constraint content_relationships_no_self check (from_page_id <> to_page_id)
) STRICT;

CREATE TABLE lead_notes (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  lead_id TEXT not null references leads (id),
  body text not null,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  created_by TEXT not null references admin_identities (user_id),
  constraint lead_notes_body_length check (
    length(body) between 1 and 2000
  )
) STRICT;

CREATE TABLE vendors (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  business_name text not null,
  contact_name text,
  phone text,
  email text,
  website text,
  source text,
  source_url text,
  discovery_notes text,
  status TEXT CHECK (status IN ('DISCOVERED','APPROVED','ACTIVE','PAUSED','INACTIVE')) not null default 'DISCOVERED',
  accepting_leads INTEGER CHECK (accepting_leads IN (0,1)) not null default 0,
  registration_number text,
  license_number text,
  insurance_verified INTEGER CHECK (insurance_verified IN (0,1)) not null default 0,
  credentials_notes text,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  updated_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  archived_at TEXT,
  constraint vendors_business_name_len check (length(business_name) between 1 and 160),
  constraint vendors_contact_name_len check (
    contact_name is null or length(contact_name) between 1 and 160
  ),
  constraint vendors_phone_len check (
    phone is null or length(phone) between 7 and 32
  ),
  constraint vendors_email_len check (
    email is null or length(email) between 3 and 200
  ),
  constraint vendors_website_len check (
    website is null or length(website) between 8 and 300
  ),
  constraint vendors_source_len check (
    source is null or length(source) between 1 and 80
  ),
  constraint vendors_source_url_len check (
    source_url is null or length(source_url) between 8 and 500
  ),
  constraint vendors_discovery_notes_len check (
    discovery_notes is null or length(discovery_notes) between 1 and 2000
  ),
  constraint vendors_accepting_requires_active check (
    accepting_leads = 0 or status = 'ACTIVE'
  ),
  constraint vendors_registration_len check (
    registration_number is null or length(registration_number) between 1 and 80
  ),
  constraint vendors_license_len check (
    license_number is null or length(license_number) between 1 and 80
  ),
  constraint vendors_credentials_notes_len check (
    credentials_notes is null or length(credentials_notes) between 1 and 2000
  )
) STRICT;

CREATE TABLE vendor_services (
  vendor_id TEXT not null references vendors (id) on delete cascade,
  service_id text not null references services (id),
  primary key (vendor_id, service_id)
) STRICT;

CREATE TABLE vendor_locations (
  vendor_id TEXT not null references vendors (id) on delete cascade,
  location_id text not null references locations (id),
  primary key (vendor_id, location_id)
) STRICT;

CREATE TABLE lead_assignments (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  lead_id TEXT not null references leads (id),
  vendor_id TEXT not null references vendors (id),
  status TEXT CHECK (status IN ('ASSIGNED','ACCEPTED','PASSED','CANCELLED')) not null default 'ASSIGNED',
  assigned_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  assigned_by TEXT not null references admin_identities (user_id),
  accepted_at TEXT,
  passed_at TEXT,
  pass_reason text,
  notification_status TEXT CHECK(notification_status IN ('PENDING','SENT','FAILED')),
  notification_attempted_at TEXT,
  notification_sent_at TEXT,
  notification_error TEXT CHECK(notification_error IS NULL OR length(notification_error) BETWEEN 1 AND 300),
  acceptance_due_at TEXT,
  constraint lead_assignments_pass_reason_len check (
    pass_reason is null or length(pass_reason) between 1 and 500
  )
) STRICT;

CREATE TABLE assignment_capabilities (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  assignment_id TEXT not null references lead_assignments (id),
  token_hash text not null,
  expires_at TEXT not null,
  revoked_at TEXT,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  constraint assignment_capabilities_token_hash_len
    check (length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  constraint assignment_capabilities_token_hash_key unique (token_hash)
) STRICT;

CREATE TABLE lead_acquisition (
  lead_id TEXT NOT NULL primary key references leads(id) on delete cascade,
  first_touch TEXT not null default '{}',
  last_touch TEXT not null default '{}',
  confidence text not null default 'KNOWN' check(confidence in ('KNOWN','UNKNOWN')),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  CHECK(json_valid(first_touch)),
  CHECK(json_valid(last_touch))
) STRICT;

CREATE TABLE lead_notification_outbox (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  lead_id TEXT not null references leads(id) on delete cascade,
  kind text not null check(kind IN ('operations_new_lead','homeowner_receipt')),
  public_reference text not null,
  status text not null default 'PENDING' check(status in ('PENDING','SENDING','SENT','FAILED')),
  attempts integer not null default 0,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  locked_at TEXT,
  sent_at TEXT,
  last_error text,
  unique(lead_id,kind)
) STRICT;

CREATE TABLE vendor_signups (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  submission_key TEXT not null unique,
  payload TEXT not null,
  consent_version text not null,
  consented_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  status text not null default 'PENDING' check (status in ('PENDING','CREATED','LINKED','DISMISSED')),
  vendor_id TEXT references vendors(id),
  reviewed_by TEXT references admin_identities(user_id),
  reviewed_at TEXT,
  review_note text check (length(review_note)<=1000),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  constraint signup_payload_object check (json_valid(payload) AND json_type(payload)='object'),
  constraint signup_review_state check (
    (status='PENDING' and reviewed_by is null and reviewed_at is null and vendor_id is null) or
    (status='DISMISSED' and reviewed_by is not null and reviewed_at is not null and vendor_id is null) or
    (status in ('CREATED','LINKED') and reviewed_by is not null and reviewed_at is not null and vendor_id is not null)
  )
) STRICT;

CREATE TABLE network_invitations (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  assignment_id TEXT not null references lead_assignments(id),
  party text not null check(party in ('HOMEOWNER','VENDOR')),
  token_hash text not null unique check(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  recipient text not null,
  expires_at TEXT not null,
  revoked_at TEXT,
  status text not null default 'SENDING' check(status in ('SENDING','SENT','FAILED','UNCERTAIN')),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  sent_at TEXT,
  error_code text,
  actor_user_id TEXT not null references admin_identities(user_id)
) STRICT;

CREATE TABLE network_reports (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  invitation_id TEXT not null unique references network_invitations(id),
  assignment_id TEXT not null references lead_assignments(id),
  party text not null check(party in ('HOMEOWNER','VENDOR')),
  contact text not null check(contact in ('YES','NO','UNKNOWN')),
  outcome text not null check(outcome in ('DISCUSSING','ESTIMATE','SCHEDULED','COMPLETED','DID_NOT_PROCEED','PENDING')),
  rating integer check(rating between 1 and 5),
  note text not null default '' check(length(note)<=2000),
  help_requested INTEGER CHECK (help_requested IN (0,1)) not null default 0,
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  disputed INTEGER CHECK (disputed IN (0,1)) not null default 0,
  excluded INTEGER CHECK (excluded IN (0,1)) not null default 0,
  constraint completed_rating_only check(rating is null or (party='HOMEOWNER' and contact='YES' and outcome='COMPLETED'))
) STRICT;

CREATE TABLE network_review_events (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  report_id TEXT not null references network_reports(id),
  actor_user_id TEXT not null references admin_identities(user_id),
  action text not null check(action in ('DISPUTE','EXCLUDE','RESTORE')),
  reason text not null check(length(trim(reason)) between 1 and 1000),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
) STRICT;

CREATE TABLE vendor_progress_reports (
  id TEXT NOT NULL primary key default (lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-8'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))),
  assignment_id TEXT not null references lead_assignments(id),
  status text not null check(status in ('CONTACTED','ESTIMATE_SENT','SCHEDULED','COMPLETED','DISQUALIFIED','UNREACHABLE')),
  note text not null default '' check(length(note)<=1000),
  created_at TEXT not null default (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
) STRICT;

CREATE TABLE _transaction_guards (id TEXT NOT NULL PRIMARY KEY, success INTEGER NOT NULL CHECK(success=1)) STRICT;

create index customers_email_idx on customers (email)
  where email is not null;
create index customers_phone_idx on customers (phone)
  where phone is not null;
create index leads_customer_id_idx on leads (customer_id);
create index leads_service_id_idx on leads (service_id);
create index leads_location_id_idx on leads (location_id);
create index leads_status_idx on leads (status);
create index leads_created_at_idx on leads (created_at desc);
create index lead_status_events_lead_id_idx
  on lead_status_events (lead_id, occurred_at);
create index leads_postal_code_idx on leads (postal_code)
  where postal_code is not null;
create index leads_service_selection_status_idx
  on leads (service_selection_status)
  where service_selection_status is not null;
create index project_photos_lead_id_idx on project_photos (lead_id);
create index project_photos_created_at_idx on project_photos (created_at desc);
create index admin_users_active_idx on admin_users (active)
  where active = 1;
create index problems_slug_idx on problems (slug);
create index problem_services_service_id_idx on problem_services (service_id);
create index content_pages_status_idx on content_pages (status);
create index content_pages_published_indexable_idx
  on content_pages (status, indexable)
  where status = 'PUBLISHED';
create index content_pages_service_idx on content_pages (primary_service_id);
create index content_pages_location_idx on content_pages (primary_location_id);
create index content_pages_problem_idx on content_pages (primary_problem_id);
create index content_pages_type_service_location_idx
  on content_pages (page_type, primary_service_id, primary_location_id);
create unique index content_pages_service_unique
  on content_pages (primary_service_id)
  where page_type = 'SERVICE' and primary_service_id is not null;
create unique index content_pages_location_unique
  on content_pages (primary_location_id)
  where page_type = 'LOCATION' and primary_location_id is not null;
create unique index content_pages_service_location_unique
  on content_pages (primary_service_id, primary_location_id)
  where page_type = 'SERVICE_LOCATION'
    and primary_service_id is not null
    and primary_location_id is not null;
create index content_sources_source_id_idx on content_sources (source_id);
create index content_relationships_to_page_id_idx
  on content_relationships (to_page_id);
create index lead_status_events_actor_user_id_idx
  on lead_status_events (actor_user_id)
  where actor_user_id is not null;
create index lead_notes_lead_id_idx
  on lead_notes (lead_id, created_at desc);
create index vendors_status_idx on vendors (status);
create index vendor_services_service_id_idx on vendor_services (service_id);
create index vendor_locations_location_id_idx on vendor_locations (location_id);
create index lead_assignments_lead_id_idx
  on lead_assignments (lead_id, assigned_at desc);
create unique index lead_assignments_one_open_idx
  on lead_assignments (lead_id)
  where status in ('ASSIGNED', 'ACCEPTED');
create index assignment_capabilities_assignment_id_idx
  on assignment_capabilities (assignment_id);
create index if not exists leads_follow_up_due_idx on leads (follow_up_at) where follow_up_at is not null;
create index vendor_signups_queue_idx on vendor_signups(status,created_at);
create index vendor_signups_email_idx on vendor_signups((json_extract(payload,'$.email')),created_at);
create index network_invitations_assignment_idx on network_invitations(assignment_id,party,created_at);
create index network_reports_assignment_idx on network_reports(assignment_id,created_at);
create index vendor_progress_assignment_time on vendor_progress_reports(assignment_id,created_at desc);
CREATE INDEX admin_identities_email_idx ON admin_identities(email_normalized);
CREATE INDEX lead_notification_pending_idx ON lead_notification_outbox(status,created_at);
CREATE INDEX leads_queue_updated_idx ON leads(archived_at,status,updated_at DESC);
CREATE INDEX vendors_active_email_idx ON vendors(status,archived_at,email);
