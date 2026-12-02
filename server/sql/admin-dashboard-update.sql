BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS community_username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS community_avatar TEXT NOT NULL DEFAULT 'cat';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS area TEXT;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS ai_relevance TEXT;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS publication_status TEXT NOT NULL DEFAULT 'unpublished';
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS manual_review_requested_at TIMESTAMPTZ;
ALTER TABLE user_reports ADD COLUMN IF NOT EXISTS admin_review_override BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS report_images(
  id BIGSERIAL PRIMARY KEY,report_id BIGINT NOT NULL REFERENCES user_reports(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,ai_category TEXT,ai_relevance TEXT,ai_score DOUBLE PRECISION,ai_reason TEXT);
CREATE TABLE IF NOT EXISTS report_flags(
  id BIGSERIAL PRIMARY KEY,report_id BIGINT NOT NULL REFERENCES user_reports(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,reason TEXT NOT NULL,details TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),resolved_at TIMESTAMPTZ);
CREATE UNIQUE INDEX IF NOT EXISTS report_flags_active_user ON report_flags(report_id,user_id) WHERE active=TRUE;
CREATE TABLE IF NOT EXISTS report_confirmations(
  report_id BIGINT NOT NULL REFERENCES user_reports(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(report_id,user_id));
-- Replace only checks on this publication column. Keep all records and images.
DO $$ DECLARE constraint_row RECORD; BEGIN
  FOR constraint_row IN SELECT conname FROM pg_constraint WHERE conrelid='user_reports'::regclass
    AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%publication_status%'
  LOOP EXECUTE format('ALTER TABLE user_reports DROP CONSTRAINT %I',constraint_row.conname); END LOOP;
END $$;
-- Preserve an existing explicit administrator approval of a requested appeal.
UPDATE user_reports SET admin_review_override=TRUE
WHERE publication_status='published' AND status='approved' AND reviewed_at IS NOT NULL
  AND manual_review_requested_at IS NOT NULL AND COALESCE(ai_relevance,'') NOT IN('relevant','partially_relevant');
UPDATE user_reports SET publication_status=CASE WHEN manual_review_requested_at IS NOT NULL THEN 'under_review' ELSE 'unpublished' END
WHERE publication_status='published' AND COALESCE(ai_relevance,'') NOT IN('relevant','partially_relevant') AND NOT admin_review_override;
UPDATE user_reports SET publication_status='unpublished'
WHERE publication_status NOT IN('published','under_review','temporarily_hidden','removed','rejected','unpublished');
ALTER TABLE user_reports ADD CONSTRAINT report_publication_states
  CHECK(publication_status IN('published','under_review','temporarily_hidden','removed','rejected','unpublished'));
ALTER TABLE user_reports ADD CONSTRAINT report_publication_ai_gate
  CHECK(publication_status<>'published' OR COALESCE(ai_relevance,'') IN('relevant','partially_relevant') OR admin_review_override);
-- Removal is permanent for Community; its original record remains in My Reports.
CREATE OR REPLACE FUNCTION preserve_removed_report() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.publication_status='removed' AND NEW.publication_status<>'removed' THEN
    RAISE EXCEPTION 'A removed report cannot be republished';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS report_removed_stays_removed ON user_reports;
CREATE TRIGGER report_removed_stays_removed BEFORE UPDATE OF publication_status ON user_reports
FOR EACH ROW EXECUTE FUNCTION preserve_removed_report();
CREATE INDEX IF NOT EXISTS report_publication_queue ON user_reports(publication_status,created_at DESC);
-- Shared, versioned reminder template and per-alert snapshots.
CREATE OR REPLACE FUNCTION valid_heat_reminders(items JSONB) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(items)='array' THEN jsonb_array_length(items)=4
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) item
      WHERE jsonb_typeof(item)<>'string' OR char_length(btrim(item#>>'{}')) NOT BETWEEN 3 AND 240)
    ELSE FALSE END;
$$;
CREATE TABLE IF NOT EXISTS heat_alert_settings(
  id SMALLINT PRIMARY KEY CHECK(id=1),
  reminders JSONB NOT NULL CHECK(valid_heat_reminders(reminders)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
INSERT INTO heat_alert_settings(id,reminders) VALUES(1,
  '["Bring an umbrella for shade.","Apply sunscreen before going outdoors.","Carry drinking water and stay hydrated.","Go to the nearest cooling centre."]'::jsonb)
ON CONFLICT(id) DO NOTHING;
ALTER TABLE heat_alerts ADD COLUMN IF NOT EXISTS reminders JSONB NOT NULL DEFAULT
  '["Bring an umbrella for shade.","Apply sunscreen before going outdoors.","Carry drinking water and stay hydrated.","Go to the nearest cooling centre."]'::jsonb;
ALTER TABLE heat_alerts ADD COLUMN IF NOT EXISTS reminder_revision INTEGER NOT NULL DEFAULT 1;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='heat_alert_reminders_valid' AND conrelid='heat_alerts'::regclass) THEN
    ALTER TABLE heat_alerts ADD CONSTRAINT heat_alert_reminders_valid CHECK(valid_heat_reminders(reminders));
  END IF;
END $$;
UPDATE heat_alerts h SET reminders=s.reminders,reminder_revision=s.revision
FROM heat_alert_settings s WHERE s.id=1 AND h.origin='forecast' AND h.status IN('published','draft') AND h.ends_at>NOW();
-- Forecast publication is owned by the forecast job; former manual overrides
-- return to automatic management on its next eligible prediction run.
UPDATE heat_alerts SET automation_managed=TRUE
WHERE origin='forecast' AND forecast_metric='feels_like';
COMMIT;
