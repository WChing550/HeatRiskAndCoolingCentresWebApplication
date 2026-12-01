-- HeatSafe KL: public indoor venue discovery. Safe to run again; keeps existing data.
BEGIN;

ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS access_policy VARCHAR(30) NOT NULL DEFAULT 'no_purchase';
ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS access_notes TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS centre_sync_sources (
  external_id TEXT PRIMARY KEY CHECK (external_id ~ '^(node|way|relation)/[1-9][0-9]*$'),
  centre_id BIGINT REFERENCES cooling_centres(id) ON DELETE SET NULL,
  imported BOOLEAN NOT NULL DEFAULT FALSE,
  snapshot JSONB NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  snapshot_hash VARCHAR(64) NOT NULL,
  needs_review BOOLEAN NOT NULL DEFAULT TRUE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  missing_since TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_centre_sync_source_centre ON centre_sync_sources(centre_id);
CREATE INDEX IF NOT EXISTS idx_centre_sync_source_review ON centre_sync_sources(needs_review) WHERE centre_id IS NOT NULL;

-- Run these additions even if the earlier mall-only upgrade was already applied.
ALTER TABLE centre_sync_sources ADD COLUMN IF NOT EXISTS confirmed_air_conditioning BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE centre_sync_sources ADD COLUMN IF NOT EXISTS confirmed_free_public_entry BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE centre_sync_sources ADD COLUMN IF NOT EXISTS confirmed_outside_mall BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE VIEW centre_sync_eligibility AS
SELECT centre_id,
  BOOL_OR(imported) AS imported,
  BOOL_OR(needs_review) AS needs_review,
  BOOL_OR(missing_since IS NOT NULL) AS missing,
  BOOL_OR(confirmed_air_conditioning) AS air_conditioning_confirmed,
  BOOL_OR(confirmed_free_public_entry) AS free_entry_confirmed,
  BOOL_OR(imported) AND NOT (
    BOOL_OR(confirmed_air_conditioning AND confirmed_free_public_entry)
    AND (NOT BOOL_OR(COALESCE(snapshot->>'venue_type','')='cafe') OR BOOL_OR(confirmed_outside_mall))
  ) AS requires_confirmation
FROM centre_sync_sources WHERE centre_id IS NOT NULL GROUP BY centre_id;

CREATE TABLE IF NOT EXISTS centre_sync_jobs (
  id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running','success','failed')),
  started_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  source_data_at TIMESTAMPTZ,
  summary JSONB NOT NULL DEFAULT '{}',
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_centre_sync_job_started ON centre_sync_jobs(started_at DESC,id DESC);

ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS image_urls TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS ai_source_urls TEXT[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS centre_ai_runs (
  id BIGSERIAL PRIMARY KEY,
  centre_id BIGINT NOT NULL REFERENCES cooling_centres(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN('passed','failed','insufficient','error')),
  model TEXT NOT NULL,
  basis JSONB NOT NULL,
  osm_versions JSONB NOT NULL DEFAULT '{}',
  result JSONB NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  checked_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_centre_ai_latest ON centre_ai_runs(centre_id,id DESC);
ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS ai_approved_run_id BIGINT REFERENCES centre_ai_runs(id) ON DELETE SET NULL;
ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS source_auto_published BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS centre_source_queue (
  centre_id BIGINT PRIMARY KEY REFERENCES cooling_centres(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN('queued','running','done','blocked','error')),
  next_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_centre_source_queue_due ON centre_source_queue(next_at,centre_id);

-- Canonical contact value is shared with the API/model policy. Real contacts
-- remain subject to verification; only explicit unavailable placeholders skip.
CREATE OR REPLACE FUNCTION centre_contact_value(raw_contact TEXT) RETURNS TEXT
LANGUAGE SQL IMMUTABLE AS $contact$
  WITH cleaned AS (
    SELECT regexp_replace(COALESCE(raw_contact,''),'^[[:space:]]+|[[:space:]]+$','','g') actual
  ), labels AS (
    SELECT actual,lower(regexp_replace(actual,'[[:space:]]+',' ','g')) label FROM cleaned
  )
  SELECT CASE WHEN label IN('','n/a','n.a.','na','none','null','nil','not available','not provided','not collected','unavailable','no contact','no contact available')
    OR label ~ '^(contact( number)?|phone( number)?|telephone( number)?) (is )?(not (provided|available|collected)|unavailable)( (in|from) openstreetmap)?[.]?$'
    OR label ~ '^(not (provided|available|collected)|unavailable)( (in|from) openstreetmap)?[.]?$'
    THEN 'Not available' ELSE actual END FROM labels;
$contact$;
ALTER TABLE cooling_centres ALTER COLUMN contact SET DEFAULT 'Not available';
UPDATE cooling_centres SET contact=centre_contact_value(contact)
WHERE contact IS DISTINCT FROM centre_contact_value(contact);

-- A pass is invalidated by edits, changed/missing OSM evidence, a later failed
-- check, or expiry. Existing records are kept but need an AI pass to be public.
CREATE OR REPLACE VIEW centre_ai_eligibility AS
SELECT c.id centre_id,r.id run_id,r.status ai_status,r.model,r.checked_at,r.expires_at,
  COALESCE(r.status='passed' AND r.result->>'mode'='field_review_v3' AND r.expires_at>NOW()
    AND jsonb_array_length(COALESCE(r.result->'checks','[]'::jsonb))=5
    AND r.result->'checks' @> '[{"key":"name","status":"matched"},{"key":"address","status":"matched"},{"key":"operating_hours","status":"matched"},{"key":"photos","status":"matched"}]'::jsonb
    AND (
      (centre_contact_value(c.contact)='Not available'
       AND r.result->>'contact_policy'='optional_if_unavailable_v1'
       AND r.result->'contact_required'='false'::jsonb
       AND r.result->'checks' @> '[{"key":"contact","status":"not_applicable","value":"Not available","required":false}]'::jsonb)
      OR
      (centre_contact_value(c.contact)<>'Not available'
       AND r.result->'checks' @> jsonb_build_array(jsonb_build_object('key','contact','status','matched','value',centre_contact_value(c.contact))))
    )
    AND r.basis=jsonb_build_object('name',c.name,'address',c.address,'latitude',c.latitude::double precision,
      'longitude',c.longitude::double precision,'operating_hours',c.operating_hours,'contact',centre_contact_value(c.contact),
      'image_urls',to_jsonb(c.image_urls),'ai_source_urls',to_jsonb(c.ai_source_urls))
    AND r.osm_versions=COALESCE((SELECT jsonb_object_agg(s.external_id,s.snapshot_hash||CASE WHEN s.missing_since IS NULL THEN '' ELSE '|missing' END)
       FROM centre_sync_sources s WHERE s.centre_id=c.id),'{}'::jsonb),FALSE) passed,
  COALESCE(r.result->'photos','[]'::jsonb) photos
FROM cooling_centres c LEFT JOIN LATERAL(SELECT * FROM centre_ai_runs WHERE centre_id=c.id ORDER BY id DESC LIMIT 1) r ON TRUE;

-- Retire only the cooling-centre description. Reports/alerts keep their descriptions.
ALTER TABLE cooling_centres DROP COLUMN IF EXISTS description;
ALTER TABLE cooling_centres ADD COLUMN IF NOT EXISTS review_revision BIGINT NOT NULL DEFAULT 1;
ALTER TABLE cooling_centres ALTER COLUMN access_policy SET DEFAULT 'no_purchase';
UPDATE cooling_centres c SET access_policy=CASE WHEN EXISTS(SELECT 1 FROM centre_sync_sources s WHERE s.centre_id=c.id AND s.snapshot->>'venue_type' IN('cafe','restaurant','food_court','fast_food','ice_cream')) OR c.name ~* '(cafe|café|coffee|restaurant|kopi)' THEN 'purchase_required' ELSE 'no_purchase' END
WHERE access_policy NOT IN('no_purchase','purchase_required');
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='centre_purchase_policy_two_categories') THEN
  ALTER TABLE cooling_centres ADD CONSTRAINT centre_purchase_policy_two_categories CHECK(access_policy IN('no_purchase','purchase_required'));
END IF; END $$;
INSERT INTO centre_source_queue(centre_id,status,next_at)
SELECT c.id,'queued',NOW() FROM cooling_centres c LEFT JOIN LATERAL(SELECT result->>'mode' mode,result->>'contact_policy' contact_policy FROM centre_ai_runs WHERE centre_id=c.id ORDER BY id DESC LIMIT 1) last_run ON TRUE
WHERE last_run.mode IS DISTINCT FROM 'field_review_v3'
  OR (centre_contact_value(c.contact)='Not available' AND last_run.contact_policy IS DISTINCT FROM 'optional_if_unavailable_v1')
ON CONFLICT(centre_id) DO UPDATE SET status='queued',next_at=NOW(),error=NULL WHERE centre_source_queue.status<>'running';
COMMIT;
