BEGIN;
CREATE INDEX IF NOT EXISTS user_reports_penalty_count ON user_reports(user_id)
  WHERE publication_status IN('rejected','removed');

-- Serialise decisions for the same author and enforce a combined report count.
-- Administrator accounts are exempt. Existing reports and images are retained.
CREATE OR REPLACE FUNCTION deactivate_at_report_limit(target_user BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE account_row RECORD; bad_count BIGINT;
BEGIN
  SELECT id,full_name,role,account_status INTO account_row FROM users WHERE id=target_user FOR UPDATE;
  IF NOT FOUND OR account_row.role<>'user' OR account_row.account_status<>'active' THEN RETURN FALSE; END IF;
  SELECT COUNT(*) INTO bad_count FROM user_reports
    WHERE user_id=target_user AND publication_status IN('rejected','removed');
  IF bad_count<10 THEN RETURN FALSE; END IF;
  UPDATE users SET account_status='deactivated',updated_at=NOW() WHERE id=target_user;
  IF to_regclass('user_sessions') IS NOT NULL THEN
    DELETE FROM user_sessions WHERE sess->'user'->>'id'=target_user::text;
  END IF;
  INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary,details)
    VALUES(NULL,'HeatSafe KL','Automatically deactivated user','User Management','user',target_user::text,
      'Deactivated '||account_row.full_name||' after '||bad_count||' rejected or removed reports',
      jsonb_build_object('rejected_removed_reports',bad_count,'threshold',10,'automatic',TRUE));
  RETURN TRUE;
END $$;

CREATE OR REPLACE FUNCTION enforce_user_report_limit() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.publication_status NOT IN('rejected','removed') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.publication_status IN('rejected','removed') THEN RETURN NEW; END IF;
  END IF;
  PERFORM deactivate_at_report_limit(NEW.user_id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS report_limit_deactivation ON user_reports;
CREATE TRIGGER report_limit_deactivation AFTER INSERT OR UPDATE OF publication_status ON user_reports
FOR EACH ROW EXECUTE FUNCTION enforce_user_report_limit();

-- Apply the requested rule to already qualifying active accounts once now.
-- Rerunning this upgrade does not duplicate events for deactivated accounts.
SELECT deactivate_at_report_limit(u.id) FROM users u
WHERE u.role='user' AND u.account_status='active'
  AND (SELECT COUNT(*) FROM user_reports r WHERE r.user_id=u.id AND r.publication_status IN('rejected','removed'))>=10
ORDER BY u.id;
COMMIT;
