-- Durable idempotency for the guarded, exact-manifest D1 editorial publisher.
-- No operational data or source content is modified by this migration.
CREATE TABLE _content_releases (
  manifest_sha256 TEXT NOT NULL PRIMARY KEY CHECK(length(manifest_sha256)=64 AND manifest_sha256 NOT GLOB '*[^0-9a-f]*'),
  review_sha256 TEXT NOT NULL CHECK(length(review_sha256)=64 AND review_sha256 NOT GLOB '*[^0-9a-f]*'),
  database_id TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  page_ids TEXT NOT NULL CHECK(json_valid(page_ids) AND json_type(page_ids)='array')
) STRICT;
