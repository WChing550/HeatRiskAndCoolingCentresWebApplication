BEGIN;
-- Run after the existing admin-dashboard-update.sql upgrade.
CREATE OR REPLACE FUNCTION valid_heat_reminders(items JSONB) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(items)='array' THEN jsonb_array_length(items) BETWEEN 1 AND 20
    AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) item
      WHERE jsonb_typeof(item)<>'string' OR char_length(btrim(item#>>'{}')) NOT BETWEEN 3 AND 240)
    ELSE FALSE END;
$$;
ALTER TABLE heat_alert_settings ADD COLUMN IF NOT EXISTS reminder_defaults_version SMALLINT NOT NULL DEFAULT 1;
-- Append the two new tips once, retaining existing administrator wording/order.
DO $$ DECLARE saved JSONB; tip TEXT; BEGIN
  SELECT reminders INTO saved FROM heat_alert_settings WHERE id=1 AND reminder_defaults_version<2 FOR UPDATE;
  IF FOUND THEN
    FOREACH tip IN ARRAY ARRAY['Wear lightweight, breathable clothing.','Bring a small portable fan when going outdoors.'] LOOP
      IF jsonb_array_length(saved)<20 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(saved) item WHERE lower(btrim(item#>>'{}'))=lower(tip)) THEN
        saved:=saved||jsonb_build_array(tip);
      END IF;
    END LOOP;
    UPDATE heat_alert_settings SET reminders=saved,reminder_defaults_version=2,revision=revision+1,updated_at=NOW() WHERE id=1;
  END IF;
END $$;
ALTER TABLE heat_alerts ALTER COLUMN reminders SET DEFAULT
  '["Bring an umbrella for shade.","Apply sunscreen before going outdoors.","Carry drinking water and stay hydrated.","Go to the nearest cooling centre.","Wear lightweight, breathable clothing.","Bring a small portable fan when going outdoors."]'::jsonb;
ALTER TABLE heat_alerts ADD COLUMN IF NOT EXISTS forecast_peak_c DOUBLE PRECISION;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='heat_alerts'::regclass AND conname='heat_alert_peak_range') THEN
    ALTER TABLE heat_alerts ADD CONSTRAINT heat_alert_peak_range CHECK(forecast_peak_c IS NULL OR forecast_peak_c BETWEEN -100 AND 100);
  END IF;
END $$;
-- Restore saved peak values from their original forecast batch where available.
UPDATE heat_alerts a SET forecast_peak_c=p.feels_like_c FROM weather_forecast_points p
WHERE a.forecast_peak_c IS NULL AND a.origin='forecast'
  AND a.weather_forecast_batch_id=p.batch_id AND a.forecast_target_at=p.target_at;
UPDATE heat_alerts a SET reminders=s.reminders,reminder_revision=s.revision
FROM heat_alert_settings s WHERE s.id=1 AND a.origin='forecast'
  AND a.status IN('published','draft') AND a.ends_at>NOW();
COMMIT;
