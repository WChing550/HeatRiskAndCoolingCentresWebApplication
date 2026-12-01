import {notifyAlertSubscribers} from './accountFeatures.js';
import {walkingDirections} from './centreLocation.js';
import {savedPhotos} from './centrePhotos.js';
import {contactValue} from './centreContact.js';
// HeatSafe KL — Admin submodules:
//   1. User Management            4. Heat Alert Management
//   2. Centre Verification        5. Activity Log / Audit Trail
//   3. Advanced Heat Analytics
// Registered from index.js with registerAdminFeatures(app, helpers).
import {pool} from './db.js';
import {riskLevel} from './heat.js';

const TZ = 'Asia/Kuala_Lumpur';

/* ---------- shared SQL fragments & helpers (also used by index.js) ---------- */
export const TODAY_KL = `(NOW() AT TIME ZONE '${TZ}')::date`;
// A centre is "expired" when it is verified but its next inspection date has passed.
export const EXPIRED_SQL = `(c.verification_status='verified' AND c.next_inspection_date IS NOT NULL AND c.next_inspection_date<${TODAY_KL})`;

const pad = v => String(v).padStart(2, '0');
// node-pg returns DATE columns as local-midnight Date objects; turn them back into 'YYYY-MM-DD'.
export const ymd = v => v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : v ?? null;
const todayKL = () => new Date().toLocaleDateString('en-CA', {timeZone: TZ});
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const isId = v => /^\d+$/.test(String(v));
const bad = (res, msg, code = 400) => res.status(code).json({error: msg});

// Shape a cooling_centres row for the API. `verified` now means "currently verified and not expired",
// so every existing client check (centres.filter(c=>c.verified)) keeps working.
export function centreOut(row) {
  if (!row) return row;
  const expired = row.expired ?? (row.verification_status === 'verified' && row.next_inspection_date != null && ymd(row.next_inspection_date) < todayKL());
  const {expired: _drop, ...rest} = row;
  return {
    ...rest,
    contact: contactValue(row.contact),
    image_urls: [...new Set([...savedPhotos(row),...(row.ai_photos||[]).map(p=>p.url)])],
    walking_directions_url: walkingDirections(row),
    last_inspection_date: ymd(row.last_inspection_date),
    next_inspection_date: ymd(row.next_inspection_date),
    verified: Boolean(row.verified) && row.source_auto_published === true && !expired && row.ai_passed === true && row.ai_run_id!=null && String(row.ai_approved_run_id)===String(row.ai_run_id),
    effective_status: row.verification_status === 'verified' && (row.source_auto_published !== true || row.ai_passed !== true || row.ai_run_id==null || String(row.ai_approved_run_id)!==String(row.ai_run_id)) ? 'pending'
      : row.verification_status === 'verified' && expired ? 'expired' : row.verification_status
  };
}

/* ---------- audit trail ---------- */
export async function logActivity(req, {action, module, recordType = null, recordId = null, summary, details = null}) {
  try {
    const u = req.session.user;
    await pool.query(
      'INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [u.id, u.fullName, action, module, recordType, recordId == null ? null : String(recordId), summary, details ? JSON.stringify(details) : null]
    );
  } catch (e) {
    // An audit-log failure must never block the admin's real action.
    console.error('Activity log failed:', e.message);
  }
}

const norm = v => Array.isArray(v) ? v.join(', ') : v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
// Build {Label:{from,to}} for fields that actually changed.
export function diffFields(before, after, fields) {
  const out = {};
  for (const [key, label] of Object.entries(fields)) {
    if (norm(before?.[key]) !== norm(after?.[key])) out[label] = {from: norm(before?.[key]) || null, to: norm(after?.[key]) || null};
  }
  return out;
}

/* ---------- heat alerts ---------- */
const SEVERITIES = ['Low', 'Moderate', 'High'];
const alertState = a => {
  if (a.status !== 'published') return a.status;
  const now = Date.now();
  return now < +new Date(a.starts_at) ? 'scheduled' : now >= +new Date(a.ends_at) ? 'expired' : 'active';
};
function parseAlert(b, str) {
  const title = str(b.title), description = str(b.description), severity = b.severity, area = str(b.affectedArea) || 'Kuala Lumpur';
  const starts = new Date(b.startsAt), ends = new Date(b.endsAt);
  if (!title || title.length > 160) return {error: 'Enter an alert title (up to 160 characters).'};
  if (!description) return {error: 'Enter an alert description.'};
  if (!SEVERITIES.includes(severity)) return {error: 'Choose a severity: Low, Moderate or High.'};
  if (area.length > 160) return {error: 'Affected area is too long.'};
  if (isNaN(starts) || isNaN(ends)) return {error: 'Enter valid start and end times.'};
  if (ends <= starts) return {error: 'The end time must be after the start time.'};
  return {title, description, severity, area, starts: starts.toISOString(), ends: ends.toISOString()};
}
const ALERT_FIELDS = {title: 'Title', description: 'Description', severity: 'Severity', affected_area: 'Affected area', starts_at: 'Start', ends_at: 'End', status: 'Status'};

/* ---------- analytics thresholds ---------- */
const periodWhere = {
  current: 'observed_at>=NOW()-make_interval(days=>$1::int) AND observed_at<=NOW()',
  previous: 'observed_at>=NOW()-make_interval(days=>$1::int*2) AND observed_at<NOW()-make_interval(days=>$1::int)'
};
const SUMMARY_SQL = where => `SELECT COUNT(*)::int AS readings,
  ROUND(AVG(temperature_c)::numeric,1)::float AS avg_temp,
  ROUND(AVG(feels_like_c)::numeric,1)::float AS avg_feels_like,
  ROUND(MAX(feels_like_c)::numeric,1)::float AS max_feels_like,
  ROUND(MAX(temperature_c)::numeric,1)::float AS max_temp,
  COUNT(*) FILTER(WHERE risk_level='Low')::int AS low,
  COUNT(*) FILTER(WHERE risk_level='Moderate')::int AS moderate,
  COUNT(*) FILTER(WHERE risk_level='High')::int AS high
  FROM feels_like_readings WHERE ${where}`;

export function registerAdminFeatures(app, {auth, admin, ar, upload, str, file}) {
  registerFeedbackFeatures(app, {auth, admin, ar, str, pool, logActivity});
  /* ================= 1. USER MANAGEMENT ================= */
  app.get('/api/admin/users', auth, admin, ar(async (_q, s) => {
    const r = await pool.query(`SELECT u.id,u.full_name,u.email,u.username,u.role,u.account_status,u.created_at,u.updated_at,
      COUNT(r.id)::int total_reports,
      COUNT(r.id) FILTER(WHERE r.status='pending')::int pending_reports,
      COUNT(r.id) FILTER(WHERE r.status='approved')::int approved_reports,
      COUNT(r.id) FILTER(WHERE r.status='rejected')::int rejected_reports,
      MAX(r.created_at) last_report_at
      FROM users u LEFT JOIN user_reports r ON r.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC`);
    s.json(r.rows);
  }));

  app.get('/api/admin/users/:id/reports', auth, admin, ar(async (q, s) => {
    if (!isId(q.params.id)) return bad(s, 'User not found.', 404);
    const u = await pool.query('SELECT id,full_name,email,username,role,account_status,created_at FROM users WHERE id=$1', [q.params.id]);
    if (!u.rowCount) return bad(s, 'User not found.', 404);
    const r = await pool.query('SELECT * FROM user_reports WHERE user_id=$1 ORDER BY created_at DESC', [q.params.id]);
    s.json({user: u.rows[0], reports: r.rows});
  }));

  app.patch('/api/admin/users/:id/status', auth, admin, ar(async (q, s) => {
    const id = q.params.id, st = q.body.status;
    if (!isId(id)) return bad(s, 'User not found.', 404);
    if (!['active', 'deactivated'].includes(st)) return bad(s, 'Status must be active or deactivated.');
    if (String(q.session.user.id) === String(id)) return bad(s, 'You cannot change the status of your own account.');
    const r = await pool.query('UPDATE users SET account_status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,full_name,email,username,role,account_status', [st, id]);
    if (!r.rowCount) return bad(s, 'User not found.', 404);
    // Deactivation takes effect immediately: end every live session this user has.
    if (st === 'deactivated') await pool.query("DELETE FROM user_sessions WHERE sess->'user'->>'id'=$1", [String(id)]).catch(e => console.error('Session cleanup failed:', e.message));
    await logActivity(q, {action: st === 'active' ? 'Activated user account' : 'Deactivated user account', module: 'User Management', recordType: 'user', recordId: id, summary: `${st === 'active' ? 'Activated' : 'Deactivated'} account of ${r.rows[0].full_name} (${r.rows[0].email})`});
    s.json(r.rows[0]);
  }));

  /* ================= 2. CENTRE VERIFICATION ================= */
  app.get('/api/admin/verification', auth, admin, ar(async (_q, s) => {
    const r = await pool.query(`SELECT c.*,
      to_char(c.last_inspection_date,'YYYY-MM-DD') last_inspection_date,
      to_char(c.next_inspection_date,'YYYY-MM-DD') next_inspection_date,
      CASE WHEN c.source_auto_published THEN 'Automatic source worker' ELSE vu.full_name END verified_by_name,${EXPIRED_SQL} expired,
      (c.next_inspection_date-${TODAY_KL}) days_until_next,
      (SELECT COUNT(*)::int FROM centre_inspections i WHERE i.centre_id=c.id) inspection_count,
      COALESCE(osm.items,'[]'::jsonb) osm_sources,
      COALESCE(osm.needs_review,FALSE) OR(c.verification_status='verified' AND COALESCE(oe.requires_confirmation,FALSE)) osm_needs_review,
      COALESCE(oe.requires_confirmation,FALSE) osm_requires_confirmation,
      COALESCE(oe.air_conditioning_confirmed,FALSE) osm_air_conditioning_confirmed,
      COALESCE(oe.free_entry_confirmed,FALSE) osm_free_public_entry_confirmed,
      ai.passed ai_passed,ai.ai_status,ai.checked_at ai_checked_at,ai.expires_at ai_expires_at,ai.photos ai_photos,
      ai.run_id ai_run_id, air.result->'checks' ai_checks,air.basis ai_basis, sq.status source_queue_status,sq.next_at source_next_at,sq.started_at source_started_at,sq.error source_error
      FROM cooling_centres c LEFT JOIN users vu ON vu.id=c.verified_by
      LEFT JOIN centre_sync_eligibility oe ON oe.centre_id=c.id
      LEFT JOIN centre_ai_eligibility ai ON ai.centre_id=c.id
      LEFT JOIN centre_ai_runs air ON air.id=ai.run_id
      LEFT JOIN centre_source_queue sq ON sq.centre_id=c.id
      LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object(
        'external_id',src.external_id,'snapshot',src.snapshot,'snapshot_hash',src.snapshot_hash,
        'imported',src.imported,'needs_review',src.needs_review,'missing_since',src.missing_since,
        'last_seen_at',src.last_seen_at,'changed_at',src.changed_at,
        'confirmed_air_conditioning',src.confirmed_air_conditioning,'confirmed_free_public_entry',src.confirmed_free_public_entry,
        'confirmed_outside_mall',src.confirmed_outside_mall) ORDER BY src.external_id) items,
        bool_or(src.needs_review) needs_review FROM centre_sync_sources src WHERE src.centre_id=c.id) osm ON TRUE
      ORDER BY c.name`);
    const summary = {total: r.rowCount, verified: 0, pending: 0, rejected: 0, expired: 0, dueSoon: 0, overdue: 0};
    const centres = r.rows.map(row => {
      const days = row.days_until_next == null ? null : Number(row.days_until_next);
      const effective = row.verification_status === 'verified' && (!row.source_auto_published || !row.ai_passed || String(row.ai_approved_run_id)!==String(row.ai_run_id)) ? 'pending'
        : row.verification_status === 'verified' && row.expired ? 'expired' : row.verification_status;
      // Reminder logic: overdue = date passed, due_soon = within 30 days (verified or scheduled-pending centres only).
      const due = days != null && ['verified', 'pending'].includes(row.verification_status) ? (days < 0 ? 'overdue' : days <= 30 ? 'due_soon' : 'ok') : null;
      summary[effective]++;
      if (due === 'overdue') summary.overdue++;
      if (due === 'due_soon') summary.dueSoon++;
      const {expired: _e, days_until_next: _d, ...rest} = row;
      return {...rest, effective_status: effective, days_until_next: days, due};
    });
    s.json({summary, centres});
  }));

  app.get('/api/admin/centres/:id/inspections', auth, admin, ar(async (q, s) => {
    if (!isId(q.params.id)) return bad(s, 'Centre not found.', 404);
    const r = await pool.query(`SELECT i.id,i.outcome,to_char(i.inspected_at,'YYYY-MM-DD') inspected_at,
      to_char(i.next_inspection_date,'YYYY-MM-DD') next_inspection_date,i.remarks,i.evidence_url,i.created_at,u.full_name inspector_name
      FROM centre_inspections i LEFT JOIN users u ON u.id=i.inspected_by WHERE i.centre_id=$1 ORDER BY i.created_at DESC,i.id DESC`, [q.params.id]);
    s.json(r.rows);
  }));

  // Historical inspections stay readable; publication is owned by the worker.
  app.post('/api/admin/centres/:id/inspections', auth, admin, (_q, s) => {
    s.status(409).json({error: 'Cooling centre publication now follows automatic source checks. No manual approval is required.'});
  });

  /* ================= 3. HEAT ALERTS ================= */
  // Public: only alerts that are published AND inside their start/end window.
  app.get('/api/alerts/active', ar(async (_q, s) => {
    const r = await pool.query(`SELECT id,title,description,severity,affected_area,starts_at,ends_at,published_at,origin,forecast_metric,forecast_target_at,forecast_initial_lead_hours FROM heat_alerts
      WHERE status='published' AND starts_at<=NOW() AND ends_at>NOW()
        AND (origin<>'forecast' OR forecast_metric='feels_like')
        AND (origin<>'forecast' OR automation_managed=FALSE OR forecast_target_at<=NOW()+INTERVAL '24 hours')
      ORDER BY CASE severity WHEN 'High' THEN 1 WHEN 'Moderate' THEN 2 ELSE 3 END,starts_at DESC LIMIT 10`);
    s.json(r.rows);
  }));

  app.get('/api/admin/alerts', auth, admin, ar(async (_q, s) => {
    const r = await pool.query('SELECT a.*,u.full_name created_by_name FROM heat_alerts a LEFT JOIN users u ON u.id=a.created_by ORDER BY a.created_at DESC LIMIT 300');
    s.json(r.rows.map(a => ({...a, state: alertState(a)})));
  }));

  app.post('/api/admin/alerts', auth, admin, ar(async (q, s) => {
    const p = parseAlert(q.body, str);
    if (p.error) return bad(s, p.error);
    const publish = q.body.publish === true || q.body.publish === 'true';
    if (publish && new Date(p.ends) <= new Date()) return bad(s, 'The end time has already passed, so this alert cannot be published.');
    const r = await pool.query(`INSERT INTO heat_alerts(title,description,severity,affected_area,starts_at,ends_at,status,created_by,published_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $7::varchar='published' THEN NOW() END) RETURNING *`,
      [p.title, p.description, p.severity, p.area, p.starts, p.ends, publish ? 'published' : 'draft', q.session.user.id]);
    const a = r.rows[0];
    await logActivity(q, {action: publish ? 'Published heat alert' : 'Created heat alert draft', module: 'Alert Management', recordType: 'heat_alert', recordId: a.id, summary: `${publish ? 'Published' : 'Created draft of'} ${a.severity} alert "${a.title}" for ${a.affected_area}`});
    if (publish) notifyAlertSubscribers(a); // emails opted-in users; not awaited
    s.status(201).json({...a, state: alertState(a)});
  }));

  app.put('/api/admin/alerts/:id', auth, admin, ar(async (q, s) => {
    if (!isId(q.params.id)) return bad(s, 'Alert not found.', 404);
    const p = parseAlert(q.body, str);
    if (p.error) return bad(s, p.error);
    const before = await pool.query('SELECT * FROM heat_alerts WHERE id=$1', [q.params.id]);
    if (!before.rowCount) return bad(s, 'Alert not found.', 404);
    if (before.rows[0].status === 'published' && new Date(p.ends) <= new Date()) return bad(s, 'A published alert cannot end in the past. Deactivate it instead.');
    const r = await pool.query('UPDATE heat_alerts SET title=$1,description=$2,severity=$3,affected_area=$4,starts_at=$5,ends_at=$6,automation_managed=FALSE,updated_at=NOW() WHERE id=$7 RETURNING *', [p.title, p.description, p.severity, p.area, p.starts, p.ends, q.params.id]);
    const a = r.rows[0], changes = diffFields(before.rows[0], a, ALERT_FIELDS);
    if (Object.keys(changes).length) await logActivity(q, {action: 'Updated heat alert', module: 'Alert Management', recordType: 'heat_alert', recordId: a.id, summary: `Updated alert "${a.title}"`, details: {changes}});
    s.json({...a, state: alertState(a)});
  }));

  app.patch('/api/admin/alerts/:id/status', auth, admin, ar(async (q, s) => {
    const st = q.body.status;
    if (!isId(q.params.id)) return bad(s, 'Alert not found.', 404);
    if (!['published', 'deactivated', 'draft'].includes(st)) return bad(s, 'Invalid alert status.');
    const before = await pool.query('SELECT * FROM heat_alerts WHERE id=$1', [q.params.id]);
    if (!before.rowCount) return bad(s, 'Alert not found.', 404);
    if (st === 'published' && new Date(before.rows[0].ends_at) <= new Date()) return bad(s, 'The end time has already passed. Edit the alert times before publishing.');
    const r = await pool.query("UPDATE heat_alerts SET status=$1::varchar,published_at=CASE WHEN $1::varchar='published' THEN NOW() ELSE published_at END,automation_managed=FALSE,updated_at=NOW() WHERE id=$2 RETURNING *", [st, q.params.id]);
    const a = r.rows[0];
    await logActivity(q, {action: st === 'published' ? 'Published heat alert' : st === 'deactivated' ? 'Deactivated heat alert' : 'Moved heat alert to draft', module: 'Alert Management', recordType: 'heat_alert', recordId: a.id, summary: `${st === 'published' ? 'Published' : st === 'deactivated' ? 'Deactivated' : 'Moved to draft:'} alert "${a.title}"`, details: {changes: {Status: {from: before.rows[0].status, to: st}}}});
    if (st === 'published' && before.rows[0].status !== 'published') notifyAlertSubscribers(a); // not awaited
    s.json({...a, state: alertState(a)});
  }));

  /* ================= 4. ACTIVITY LOG ================= */
  app.get('/api/admin/activity', auth, admin, ar(async (q, s) => {
    const page = Math.max(1, parseInt(q.query.page) || 1), size = 25, where = [], params = [];
    const bind = v => { params.push(v); return '$' + params.length; };
    const mod = str(q.query.module), act = str(q.query.action), search = str(q.query.search), from = str(q.query.from), to = str(q.query.to);
    if (mod) where.push(`module=${bind(mod)}`);
    if (act) where.push(`action=${bind(act)}`);
    if (search) {
      const like = bind('%' + search.replace(/[%_\\]/g, '\\$&') + '%');
      where.push(`(admin_name ILIKE ${like} OR summary ILIKE ${like} OR action ILIKE ${like} OR COALESCE(record_id,'') ILIKE ${like})`);
    }
    if (isDate(from)) where.push(`created_at>=(${bind(from)}::date)::timestamp AT TIME ZONE '${TZ}'`);
    if (isDate(to)) where.push(`created_at<((${bind(to)}::date)+1)::timestamp AT TIME ZONE '${TZ}'`);
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const [rows, total, mods, acts] = await Promise.all([
      pool.query(`SELECT id,admin_id,admin_name,action,module,record_type,record_id,summary,details,created_at FROM admin_activity_logs ${w} ORDER BY created_at DESC,id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, params),
      pool.query(`SELECT COUNT(*)::int total FROM admin_activity_logs ${w}`, params),
      pool.query('SELECT DISTINCT module FROM admin_activity_logs ORDER BY module'),
      pool.query('SELECT DISTINCT action FROM admin_activity_logs ORDER BY action')
    ]);
    s.json({rows: rows.rows, total: total.rows[0].total, page, pageSize: size, modules: mods.rows.map(x => x.module), actions: acts.rows.map(x => x.action)});
  }));

  /* ================= 5. ADVANCED ANALYTICS ================= */
  app.get('/api/admin/analytics', auth, admin, ar(async (q, s) => {
    const days = [7, 30, 90].includes(Number(q.query.days)) ? Number(q.query.days) : 7, p = [days];
    const [cur, prev, daily, hourly, peak, loc, rep] = await Promise.all([
      pool.query(SUMMARY_SQL(periodWhere.current), p),
      pool.query(SUMMARY_SQL(periodWhere.previous), p),
      pool.query(`SELECT to_char((observed_at AT TIME ZONE '${TZ}')::date,'YYYY-MM-DD') AS day,
        ROUND(AVG(temperature_c)::numeric,1)::float AS avg_temp,ROUND(AVG(feels_like_c)::numeric,1)::float AS avg_feels_like,ROUND(MAX(feels_like_c)::numeric,1)::float AS max_feels_like,
        COUNT(*)::int AS readings,COUNT(*) FILTER(WHERE risk_level='Low')::int AS low,COUNT(*) FILTER(WHERE risk_level='Moderate')::int AS moderate,COUNT(*) FILTER(WHERE risk_level='High')::int AS high
        FROM feels_like_readings WHERE ${periodWhere.current} GROUP BY 1 ORDER BY 1`, p),
      pool.query(`SELECT EXTRACT(HOUR FROM observed_at AT TIME ZONE '${TZ}')::int AS hour,ROUND(AVG(feels_like_c)::numeric,1)::float AS avg_feels_like,ROUND(MAX(feels_like_c)::numeric,1)::float AS max_feels_like,COUNT(*)::int AS readings
        FROM feels_like_readings WHERE ${periodWhere.current} GROUP BY 1 ORDER BY 1`, p),
      pool.query(`SELECT id,city,observed_at,feels_like_c::float AS feels_like_c,temperature_c::float AS temperature_c,humidity,risk_level
        FROM feels_like_readings WHERE ${periodWhere.current} ORDER BY feels_like_c DESC,observed_at DESC LIMIT 5`, p),
      // Readings grouped into ~1 km cells (2 decimal places). Only places where readings were really recorded are returned.
      pool.query(`SELECT ROUND(latitude::numeric,2)::float AS lat,ROUND(longitude::numeric,2)::float AS lon,COUNT(*)::int AS readings,
        ROUND(AVG(feels_like_c)::numeric,1)::float AS avg_feels_like,ROUND(MAX(feels_like_c)::numeric,1)::float AS max_feels_like,COUNT(*) FILTER(WHERE risk_level='High')::int AS high
        FROM feels_like_readings WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND ${periodWhere.current} GROUP BY 1,2 ORDER BY readings DESC LIMIT 200`, p),
      pool.query(`SELECT COUNT(*)::int AS submitted,COUNT(*) FILTER(WHERE status='pending')::int AS pending,COUNT(*) FILTER(WHERE status='approved')::int AS approved,COUNT(*) FILTER(WHERE status='rejected')::int AS rejected
        FROM user_reports WHERE created_at>=NOW()-make_interval(days=>$1::int)`, p)
    ]);
    const hourRows = hourly.rows, peakHour = hourRows.length ? hourRows.reduce((a, b) => b.avg_feels_like > a.avg_feels_like ? b : a) : null;
    s.json({
      days, timezone: TZ, generatedAt: new Date().toISOString(),
      current: cur.rows[0], previous: prev.rows[0], daily: daily.rows, hourly: hourRows, peakHour,
      peakReadings: peak.rows, locations: loc.rows.map(l => ({...l, risk_level: riskLevel(l.avg_feels_like)})), reports: rep.rows[0]
    });
  }));
}

/* User Support: app feedback and problems */
const FEEDBACK_STATUSES = ['new', 'in_progress', 'resolved'];
const FEEDBACK_KINDS = ['feedback', 'problem'];
const FEEDBACK_ROW_FIELDS = `f.*, u.full_name AS sender_name, u.username AS sender_username,
  u.email AS sender_email, reviewer.full_name AS reviewer_name`;
const FEEDBACK_JOINS = `LEFT JOIN users u ON u.id=f.user_id
  LEFT JOIN users reviewer ON reviewer.id=f.reviewed_by`;
const FEEDBACK_SUMMARY_SQL = `SELECT COUNT(*)::int AS total,
  COUNT(*) FILTER (WHERE status='new')::int AS new,
  COUNT(*) FILTER (WHERE status='in_progress')::int AS in_progress,
  COUNT(*) FILTER (WHERE status='resolved')::int AS resolved,
  COUNT(*) FILTER (WHERE kind='problem' AND status<>'resolved')::int AS open_problems
  FROM app_feedback`;

export function registerFeedbackFeatures(app, { auth, admin, ar, str, pool, logActivity }) {
  app.get('/api/admin/feedback/summary', auth, admin, ar(async (_req, res) => {
    const result = await pool.query(FEEDBACK_SUMMARY_SQL);
    res.json(result.rows[0]);
  }));

  app.get('/api/admin/feedback', auth, admin, ar(async (req, res) => {
    const status = str(req.query.status) || 'all';
    const kind = str(req.query.kind) || 'all';
    const search = str(req.query.search);
    const pageText = req.query.page ?? '1';
    const sizeText = req.query.pageSize ?? '12';
    if (!['all', ...FEEDBACK_STATUSES].includes(status) || !['all', ...FEEDBACK_KINDS].includes(kind)) {
      return res.status(400).json({ error: 'Choose a valid message type and status.' });
    }
    if (search.length > 160 || !/^\d{1,6}$/.test(String(pageText)) || !/^\d{1,2}$/.test(String(sizeText))) {
      return res.status(400).json({ error: 'Invalid search or page.' });
    }
    const page = Number(pageText);
    const pageSize = Number(sizeText);
    if (page < 1 || pageSize < 1 || pageSize > 50) {
      return res.status(400).json({ error: 'Invalid page or page size.' });
    }
    const values = [];
    const clauses = [];
    if (status !== 'all') {
      values.push(status);
      clauses.push(`f.status=$${values.length}`);
    }
    if (kind !== 'all') {
      values.push(kind);
      clauses.push(`f.kind=$${values.length}`);
    }
    if (search) {
      values.push(search);
      clauses.push(`strpos(lower(concat_ws(' ',f.subject,f.message,u.full_name,u.username,u.email)),lower($${values.length}))>0`);
    }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM app_feedback f ${FEEDBACK_JOINS} ${where}`, values);
    const total = count.rows[0].total;
    const effectivePage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    const [rows, summary] = await Promise.all([
      pool.query(`SELECT ${FEEDBACK_ROW_FIELDS} FROM app_feedback f ${FEEDBACK_JOINS} ${where}
        ORDER BY CASE f.status WHEN 'new' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
          CASE WHEN f.kind='problem' THEN 0 ELSE 1 END, f.created_at DESC, f.id DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pageSize, (effectivePage - 1) * pageSize]),
      pool.query(FEEDBACK_SUMMARY_SQL),
    ]);
    res.json({ rows: rows.rows, total, page: effectivePage, pageSize, summary: summary.rows[0] });
  }));

  app.patch('/api/admin/feedback/:id', auth, admin, ar(async (req, res) => {
    if (!/^\d{1,18}$/.test(String(req.params.id))) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    const status = str(req.body.status);
    if (!FEEDBACK_STATUSES.includes(status) || typeof req.body.adminNote !== 'string') {
      return res.status(400).json({ error: 'Choose a valid status and enter a text note.' });
    }
    const note = req.body.adminNote.trim();
    const revision = req.body.revision;
    if (note.length > 2000 || !Number.isSafeInteger(revision) || revision < 1 || revision > 2147483646) {
      return res.status(400).json({ error: 'The note must be at most 2000 characters and the message version must be valid.' });
    }
    const result = await pool.query(`WITH changed AS (
      UPDATE app_feedback SET status=$1, admin_note=$2, reviewed_by=$3,
        reviewed_at=NOW(), updated_at=NOW(), revision=revision+1
      WHERE id=$4 AND revision=$5 RETURNING *
    ) SELECT ${FEEDBACK_ROW_FIELDS} FROM changed f ${FEEDBACK_JOINS}`,
    [status, note, req.session.user.id, req.params.id, revision]);
    if (!result.rowCount) {
      const exists = await pool.query('SELECT 1 FROM app_feedback WHERE id=$1', [req.params.id]);
      return res.status(exists.rowCount ? 409 : 404).json({
        error: exists.rowCount
          ? 'Another administrator updated this message. Reload it before saving your changes.'
          : 'Message not found.',
      });
    }
    const entry = result.rows[0];
    await logActivity(req, {
      action: 'Updated app feedback', module: 'User Support',
      recordType: 'app_feedback', recordId: entry.id,
      summary: `Reviewed ${entry.kind}: ${entry.subject} (${entry.status.replace('_', ' ')})`,
      details: { status: entry.status, noteRecorded: Boolean(note) },
    });
    res.json({ entry });
  }));
}
