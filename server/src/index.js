import { registerCentreDeletionRoutes } from './centreDeletion.js';
import { resolveWeatherLocation } from './weatherLocation.js';
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import bcrypt from 'bcryptjs';
import connectPgSimple from 'connect-pg-simple';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import session from 'express-session';
import helmet from 'helmet';
import multer from 'multer';

import { pool } from './db.js';
import { feelsLikeC, riskLevel, riskAdvice } from './heat.js';
import { registerForecastRoutes } from './forecast.js';
import {
  registerAdminFeatures,
  logActivity,
  diffFields,
  centreOut,
  TODAY_KL,
  EXPIRED_SQL,
} from './adminFeatures.js';
import { registerEmailAuth, sendVerification, EMAIL_REGEX, PASSWORD_REGEX } from './emailAuth.js';
import { verifyMailer } from './mailer.js';
import { registerAccountFeatures } from './accountFeatures.js';
import { registerCentrePhotoRoutes } from './centrePhotos.js';
import { registerCentreLocationRoutes } from './centreLocation.js';
import { createCentreSyncService, registerCentreSyncRoutes } from './centreSync.js';
import { registerVenueAIRoutes, startVenueAutomation } from './centreAI.js';

import { translateToEnglish } from './translation.js';
import { registerReportModeration, createFlagService, reportAccountStatus } from './reportModeration.js';
import { registerCommunityTranslation } from './communityTranslation.js';


/* ==========================================================================
   App setup
   ========================================================================== */

const PORT = process.env.PORT || 4000;
const here = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(here, '..', process.env.UPLOAD_DIR || 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

export const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use('/uploads', express.static(uploadDir, { maxAge: '1d' }));

const PgStore = connectPgSimple(session);
app.use(
  session({
    store: new PgStore({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
    name: 'heat.sid',
    secret: process.env.SESSION_SECRET || 'development-only-change-this-secret-32chars',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 12 * 60 * 60 * 1000, // 12 hours
    },
  })
);

/* ==========================================================================
   Helpers and middleware
   ========================================================================== */

// Rate limit for register / login
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

// File uploads (one image, max 5 MB, jpeg/png/webp only)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, uploaded, cb) =>
    cb(null, Date.now() + '-' + crypto.randomBytes(6).toString('hex') + path.extname(uploaded.originalname).toLowerCase()),
});
const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 5,
  },
  fileFilter: (_req, uploaded, cb) =>
    cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(uploaded.mimetype)),
});

// Wrap async route handlers so errors reach the error handler at the bottom
const ar = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

const str = (x) => (typeof x === 'string' ? x.trim() : '');
const FULL_NAME_REGEX = /^(?=.{2,60}$)\p{L}[\p{L}\p{M}]*(?: +\p{L}[\p{L}\p{M}]*)*(?: +[Aa]\/[LlPp] +\p{L}[\p{L}\p{M}]*(?: +\p{L}[\p{L}\p{M}]*)*)?$/u;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
const toNum = (x) => (x === '' || x == null ? null : Number(x));
const file = (req) => (req.file ? '/uploads/' + req.file.filename : null);
const facilitiesList = (value) => str(value).split(',').map((x) => x.trim()).filter(Boolean);

// Coordinates must fall inside Kuala Lumpur
const inKL = (lat, lon) => Number(lat) >= 3 && Number(lat) <= 3.3 && Number(lon) >= 101.55 && Number(lon) <= 101.8;

// What the browser is allowed to know about a user
const userSafe = (u) => ({
  id: u.id,
  fullName: u.full_name,
  email: u.email,
  username: u.username,
  role: u.role,
  avatarUrl: u.role === 'admin' ? '/api/assets/admin-avatar' : u.avatar_url || null,
  communityUsername: u.community_username,
  communityAvatar: u.community_avatar,
  alertEmails: !!u.alert_emails,
  createdAt: u.created_at,
});

const endLogin = async (req, res) => {
  res.clearCookie?.('heat.sid', { path: '/' });
  if (typeof req.session?.destroy === 'function') await new Promise(resolve => req.session.destroy(() => resolve()));
  else if (req.session) req.session.user = null;
};
const auth = ar(async (req, res, next) => {
  if (!req.session?.user) return res.status(401).json({ error: 'Please sign in first.' });
  const row = (await pool.query('SELECT * FROM users WHERE id=$1::bigint', [req.session.user.id])).rows[0];
  if (!row || row.account_status !== 'active') {
    await endLogin(req, res); return res.status(403).json({ error: 'Your account has been deactivated. You may continue as a public visitor.', code: 'ACCOUNT_DEACTIVATED' });
  }
  req.session.user = userSafe(row); next();
});
const admin = (req, res, next) =>
  req.session.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator access required.' });

/* ==========================================================================
   Health + authentication
   ========================================================================== */

app.get('/api/assets/admin-avatar', (_q, s) => s.sendFile(path.resolve(here, '../assets/heatsafe-admin.png'), { maxAge: '7d' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/account/report-status', auth, ar(async (req, res) => {
  res.set('Cache-Control', 'no-store').json(await reportAccountStatus(pool, req.session.user.id));
}));
app.get(
  '/api/auth/me',
  ar(async (req, res) => {
    if (!req.session.user) return res.json({ user: null });
    // Refresh from the database so avatar / preference changes always show
    const r = await pool.query('SELECT * FROM users WHERE id=$1', [req.session.user.id]);
    if (!r.rowCount || r.rows[0].account_status !== 'active') { await endLogin(req, res); return res.json({ user: null }); }
    req.session.user = userSafe(r.rows[0]);
    res.json({ user: req.session.user });
  })
);

// Read-only username availability check, separately rate limited.
const usernameCheckLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many availability checks. Please try again in a minute.' } });
app.post('/api/auth/check-username', usernameCheckLimiter, ar(async (req, res) => {
  const username = str(req.body?.username);
  if (!USERNAME_REGEX.test(username)) return res.status(400).json({ error: 'Use 3–20 characters with letters, numbers or underscores only.' });
  const result = await pool.query('SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(username)=LOWER($1)) AS taken', [username]);
  res.set('Cache-Control', 'no-store').json({ available: !result.rows[0].taken });
}));

// Read-only email availability check; share the username check rate limit.
app.post('/api/auth/check-email', usernameCheckLimiter, ar(async (req, res) => {
  const email = str(req.body?.email);
  if (email.length > 254 || !EMAIL_REGEX.test(email)) return res.status(400).json({ error: 'Enter a valid email address, e.g. name@example.com.' });
  const result = await pool.query('SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(email)=LOWER($1)) AS taken', [email]);
  res.set('Cache-Control', 'no-store').json({ available: !result.rows[0].taken });
}));

app.post(
  '/api/auth/register',
  limiter,
  ar(async (req, res) => {
    const { fullName, email, username, password } = req.body;
    const fieldErrors = {};
    if (!FULL_NAME_REGEX.test(str(fullName))) fieldErrors.fullName = 'Please enter a valid full name (2–60 characters).';
    if (!USERNAME_REGEX.test(str(username))) fieldErrors.username = 'Use 3–20 characters with letters, numbers or underscores only.';
    if (!EMAIL_REGEX.test(str(email))) fieldErrors.email = 'Enter a valid email address, e.g. name@example.com.';
    if (typeof password !== 'string' || !PASSWORD_REGEX.test(password)) fieldErrors.password = 'Use at least 8 characters, including uppercase, lowercase and a number.';
    if (Object.keys(fieldErrors).length) return res.status(400).json({ error: 'Please correct the highlighted fields.', fieldErrors });

    try {
      const result = await pool.query(
        "INSERT INTO users(full_name,email,username,password_hash,role) VALUES($1,$2,$3,$4,'user') RETURNING *",
        [str(fullName), str(email).toLowerCase(), str(username), await bcrypt.hash(password, 12)]
      );
      const user = result.rows[0];

      // Send the verification email; a mail failure must not undo the registration
      const emailSent = await sendVerification(user, req.body.tracking).then(
        () => true,
        (e) => {
          console.error('[mail] verification email failed:', e.message);
          return false;
        }
      );

      res.status(201).json({
        message: emailSent
          ? `Account created. We sent a verification link to ${user.email}. Please verify your email, then sign in.`
          : 'Account created, but the verification email could not be sent. Use "Resend verification email" below.',
        emailSent,
        user: userSafe(user),
      });
    } catch (e) {
      if (e.code === '23505') {
        const existing = await pool.query('SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(email)=LOWER($1)) AS email, EXISTS(SELECT 1 FROM users WHERE LOWER(username)=LOWER($2)) AS username', [str(email), str(username)]);
        const conflicts = {};
        if (existing.rows[0].email) conflicts.email = 'This email is already registered. Please use another email address.';
        if (existing.rows[0].username) conflicts.username = 'This username is already taken. Please choose another.';
        return res.status(409).json({ error: 'Email or username already exists.', fieldErrors: conflicts });
      }
      throw e;
    }
  })
);

app.post(
  '/api/auth/login',
  limiter,
  ar(async (req, res) => {
    const login = str(req.body.login).toLowerCase();
    const result = await pool.query('SELECT * FROM users WHERE LOWER(email)=$1 OR LOWER(username)=$1 LIMIT 1', [login]);
    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.password_hash))) {
      return res.status(401).json({ error: 'Invalid username/email or password.' });
    }
    if (user.account_status === 'deactivated') {
      return res.status(403).json({ error: 'Your account has been deactivated. You may continue as a public visitor.' });
    }
    if (!user.email_verified) {
      return res.status(403).json({
        error: 'Please verify your email before signing in. Check your inbox for the verification link.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: 'Session error.' });
      req.session.user = userSafe(user);
      req.session.save((saveErr) =>
        saveErr ? res.status(500).json({ error: 'Session save error.' }) : res.json({ user: req.session.user })
      );
    });
  })
);

app.post('/api/auth/logout', (req, res) =>
  req.session.destroy(() => {
    res.clearCookie('heat.sid');
    res.json({ message: 'Signed out' });
  })
);

/* ==========================================================================
   Account (signed-in user)
   ========================================================================== */

app.patch(
  '/api/account/profile',
  auth,
  (req, res, next) => req.session.user.role === 'admin'
    ? res.status(403).json({ error: 'Administrator account details are read-only.' })
    : next(),
  ar(async (req, res) => {
    if (!FULL_NAME_REGEX.test(str(req.body.fullName))) return res.status(400).json({ error: 'Please enter a valid full name (2–60 characters).' });
    if (!USERNAME_REGEX.test(str(req.body.username))) return res.status(400).json({ error: 'Username must contain 3–20 letters, numbers or underscores.' });
    try {
      const result = await pool.query(
        'UPDATE users SET full_name=$1,username=$2,updated_at=NOW() WHERE id=$3 RETURNING *',
        [str(req.body.fullName), str(req.body.username), req.session.user.id]
      );
      req.session.user = userSafe(result.rows[0]);
      res.json({ user: req.session.user });
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ error: 'Username already in use.' });
      throw e;
    }
  })
);

app.patch(
  '/api/account/password',
  auth,
  ar(async (req, res) => {
    if (typeof req.body.newPassword !== 'string' || !PASSWORD_REGEX.test(req.body.newPassword)) {
      return res.status(400).json({ error: 'New password must have at least 8 characters, including uppercase, lowercase and a number.' });
    }
    const result = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.session.user.id]);
    if (!(await bcrypt.compare(String(req.body.currentPassword || ''), result.rows[0].password_hash))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (await bcrypt.compare(req.body.newPassword, result.rows[0].password_hash)) return res.status(400).json({ error: 'New password must differ from current password.' });
    await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [
      await bcrypt.hash(req.body.newPassword, 12),
      req.session.user.id,
    ]);
    res.json({ message: 'Password updated.' });
  })
);

/* ==========================================================================
   Weather + heat risk
   ========================================================================== */

async function weather(lat, lon) {
  const latitude = lat ?? 3.139, longitude = lon ?? 101.6869;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw Object.assign(new Error('Enter valid latitude and longitude.'), { status: 400 });
  }
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude), models: 'gfs_seamless',
    timezone: 'UTC', current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code'
  });
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error('Current weather source is temporarily unavailable.'), { status: 502 });
  const current = data.current;
  const temperature = current?.temperature_2m, humidity = current?.relative_humidity_2m, apparent = current?.apparent_temperature;
  const observed = typeof current?.time === 'string' ? new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(current.time) ? current.time : current.time + 'Z') : new Date(NaN);
  if (![temperature, humidity, apparent].every(v => typeof v === 'number' && Number.isFinite(v)) ||
    humidity < 0 || humidity > 100 || !Number.isFinite(+observed) || +observed > Date.now() + 300000 || Date.now() - observed > 2 * 3600000) {
    throw Object.assign(new Error('Current weather is incomplete or stale; please refresh later.'), { status: 502 });
  }
  const feels = feelsLikeC(apparent), level = riskLevel(feels);
  const conditions = {
    0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Depositing rime fog',
    51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Slight rain',
    63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain', 71: 'Slight snow', 73: 'Snow', 75: 'Heavy snow',
    77: 'Snow grains', 80: 'Slight rain showers', 81: 'Rain showers', 82: 'Heavy rain showers', 85: 'Snow showers', 86: 'Heavy snow showers',
    95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail'
  };
  const locationName = lat != null ? await resolveWeatherLocation(latitude, longitude) : 'Kuala Lumpur';
  const reading = {
    city: lat != null ? 'My location' : 'Kuala Lumpur', latitude, longitude, location_name: locationName,
    temperature_c: temperature, humidity, feels_like_c: feels, metric: 'feels_like', risk_level: level,
    weather_description: conditions[current.weather_code] || 'Weather conditions unavailable',
    observed_at: observed.toISOString(), fetched_at: new Date().toISOString(),
    source: 'Open-Meteo GFS apparent temperature', advice: riskAdvice(level)
  };
  try {
    await pool.query('INSERT INTO heat_risk_logs(city,latitude,longitude,temperature_c,humidity,feels_like_c,metric_kind,source,risk_level,weather_description,observed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [reading.city, latitude, longitude, temperature, humidity, feels, 'feels_like', reading.source, level, reading.weather_description, reading.observed_at]);
  } catch (cause) {
    if (['42P01', '42703'].includes(cause.code)) throw Object.assign(new Error('Run server/sql/heat-risk-forecast.sql in your database, then restart the API.'), { status: 503 });
    throw cause;
  }
  return reading;
}

app.get(
  '/api/weather/current',
  ar(async (req, res) => {
    if ((req.query.lat == null) !== (req.query.lon == null)) {
      return res.status(400).json({ error: 'Provide both latitude and longitude.' });
    }
    res.set('Cache-Control', 'no-store').json(await weather(toNum(req.query.lat), toNum(req.query.lon)));
  })
);

app.post(
  '/api/admin/weather/refresh',
  auth,
  admin,
  ar(async (req, res) => {
    const reading = await weather();
    await logActivity(req, {
      action: 'Refreshed weather',
      module: 'Heat Monitoring',
      recordType: 'heat_risk_log',
      summary: `Refreshed weather reading: Heat Index ${reading.feels_like_c}掳C (${reading.risk_level} risk)`,
    });
    res.set('Cache-Control', 'no-store').json(reading);
  })
);

app.get(
  '/api/weather/history',
  ar(async (req, res) => {
    const days = Math.min(90, Math.max(1, Math.trunc(Number(req.query.days) || 7)));

    const result = await pool.query(
      `SELECT
          (observed_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS day,
          ROUND(AVG(feels_like_c)::numeric, 1)::float AS avg_feels_like,
          ROUND(MAX(feels_like_c)::numeric, 1)::float AS max_feels_like,
          COUNT(*)::int AS readings,
          COUNT(*) FILTER (WHERE LOWER(risk_level) = 'low')::int AS low,
          COUNT(*) FILTER (WHERE LOWER(risk_level) = 'moderate')::int AS moderate,
          COUNT(*) FILTER (WHERE LOWER(risk_level) = 'high')::int AS high
       FROM feels_like_readings
       WHERE observed_at >= (((NOW() AT TIME ZONE 'Asia/Kuala_Lumpur')::date - ($1::int - 1))::timestamp AT TIME ZONE 'Asia/Kuala_Lumpur')
         AND observed_at < (((NOW() AT TIME ZONE 'Asia/Kuala_Lumpur')::date + 1)::timestamp AT TIME ZONE 'Asia/Kuala_Lumpur')
         AND LOWER(city) = 'kuala lumpur'
       GROUP BY 1
       ORDER BY 1`,
      [days]
    );

    res.json({ rows: result.rows });
  })
);

/* ==========================================================================
   Cooling centres
   ========================================================================== */

app.get(
  '/api/centres',
  ar(async (req, res) => {
    const all = req.query.all === 'true' && req.session.user?.role === 'admin';
    const result = await pool.query(
      `SELECT c.*,${EXPIRED_SQL} AS expired,COALESCE(osm.requires_confirmation,FALSE) osm_requires_confirmation,
        COALESCE(osm.air_conditioning_confirmed,FALSE) osm_air_conditioning_confirmed,
        COALESCE(osm.free_entry_confirmed,FALSE) osm_free_public_entry_confirmed,
        ai.passed ai_passed,ai.ai_status,ai.photos ai_photos,ai.checked_at ai_checked_at,ai.run_id ai_run_id
        FROM cooling_centres c LEFT JOIN centre_sync_eligibility osm ON osm.centre_id=c.id
        LEFT JOIN centre_ai_eligibility ai ON ai.centre_id=c.id
        ${all ? '' : 'WHERE c.verified=TRUE AND c.verification_status=\'verified\' AND ai.passed=TRUE AND c.source_auto_published=TRUE AND c.ai_approved_run_id=ai.run_id AND NOT ' + EXPIRED_SQL
      } ORDER BY c.name`
    );
    res.json(result.rows.map(centreOut));
  })
);

registerCentreLocationRoutes(app, { auth, admin, ar });
registerCentrePhotoRoutes(app, {
  pool, auth, admin, ar, str, n: toNum, kl: inKL,
  logActivity, centreOut, diffFields, uploadDir,
});

app.patch(
  '/api/admin/centres/:id/status',
  auth,
  admin,
  ar(async (req, res) => {
    if (!['open', 'temporarily_closed', 'maintenance', 'unavailable'].includes(req.body.status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const before = await pool.query('SELECT status FROM cooling_centres WHERE id=$1', [req.params.id]);
    if (!before.rowCount) return res.status(404).json({ error: 'Centre not found.' });

    const result = await pool.query('UPDATE cooling_centres SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *', [
      req.body.status,
      req.params.id,
    ]);
    await logActivity(req, {
      action: 'Updated centre status',
      module: 'Cooling Centres',
      recordType: 'cooling_centre',
      recordId: result.rows[0].id,
      summary: `Changed "${result.rows[0].name}" status to ${req.body.status}`,
      details: { changes: { 'Operational status': { from: before.rows[0].status, to: req.body.status } } },
    });
    res.json(centreOut(result.rows[0]));
  })
);

registerCentreDeletionRoutes(app, { auth, admin, ar });

/* ==========================================================================
   Community reports
   ========================================================================== */
const REPORT_AREAS = [
  'Bangsar',
  'Brickfields',
  'Bukit Bintang',
  'Bukit Jalil',
  'Cheras',
  'Chow Kit',
  'Damansara',
  'Desa ParkCity',
  'Jinjang',
  'Kepong',
  'Kuala Lumpur City Centre',
  'Kuchai Lama',
  'Mont Kiara',
  'Pudu',
  'Segambut',
  'Sentul',
  'Seputeh',
  'Setapak',
  'Setiawangsa',
  'Sri Hartamas',
  'Sri Petaling',
  'Taman Tun Dr Ismail',
  'Titiwangsa',
  'Wangsa Maju',
  'Other areas'
];

// Report location lookup: explicit requests only, serialized for the public geocoder.
const locationProofKey = crypto.randomBytes(32);
let locationQueue = Promise.resolve();
let lastLocationLookup = 0;
const locationCache = new Map();
async function reportGeocode(params) {
  const key = new URLSearchParams(params).toString();
  const cached = locationCache.get(key);
  if (cached && Date.now() - cached.time < 3600000) return cached.data;
  const job = locationQueue.then(async () => {
    const hit = locationCache.get(key);
    if (hit && Date.now() - hit.time < 3600000) return hit.data;
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 1100 - (Date.now() - lastLocationLookup))));
    lastLocationLookup = Date.now();
    const response = await fetch(`https://nominatim.openstreetmap.org/${params.lat ? 'reverse' : 'search'}?${key}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'HeatSafeKL/1.0 (report location validation)' }, signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('Location service unavailable');
    const data = await response.json();
    if (locationCache.size >= 500) locationCache.delete(locationCache.keys().next().value);
    locationCache.set(key, { data, time: Date.now() });
    return data;
  });
  locationQueue = job.catch(() => { });
  return job;
}
function reportLocationResult(row, userId) {
  const a = row.address || {};
  const lat = Number(row.lat), lon = Number(row.lon);
  const normalize = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!inKL(lat, lon) || a.country_code !== 'my' || ![a.state, a.city, a.state_district].some(x => ['kuala lumpur', 'federal territory of kuala lumpur', 'wilayah persekutuan kuala lumpur'].includes(normalize(x))) || !row.display_name) return null;
  if (['city', 'state', 'country', 'administrative'].includes(row.addresstype) && !a.suburb && !a.neighbourhood) return null;
  const aliases = [...REPORT_AREAS.filter(x => x !== 'Other areas').map(x => [normalize(x), x]), ['klcc', 'Kuala Lumpur City Centre'], ['ttdi', 'Taman Tun Dr Ismail'], ['maluri', 'Cheras'], ['taman maluri', 'Cheras']];
  const matches = new Set();
  for (const value of [a.neighbourhood, a.suburb, a.quarter, a.city_district, a.town, a.village]) {
    for (const [name, area] of aliases) if (normalize(value) === name) matches.add(area);
  }
  // Only use complete address components, not arbitrary substring matches.
  if (!matches.size) for (const part of row.display_name.split(',')) {
    for (const [name, area] of aliases) if (normalize(part) === name) matches.add(area);
  }
  const area = matches.size === 1 ? [...matches][0] : '';
  const result = { location: row.display_name, latitude: String(lat), longitude: String(lon), area };
  const payload = Buffer.from(JSON.stringify({ ...result, userId: String(userId), expires: Date.now() + 3600000 })).toString('base64url');
  return { ...result, locationProof: payload + '.' + crypto.createHmac('sha256', locationProofKey).update(payload).digest('hex') };
}
function verifyReportLocation(b, userId) {
  try {
    const [payload, signature] = str(b.locationProof).split('.');
    const expected = crypto.createHmac('sha256', locationProofKey).update(payload).digest('hex');
    if (!signature || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
    const v = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return v.userId === String(userId) && v.expires > Date.now() && v.location === str(b.location) && v.latitude === str(b.latitude) && v.longitude === str(b.longitude) && (!v.area || v.area === str(b.area));
  } catch { return false; }
}
// An unverified address is a user assertion, not a verified geographical match.
function detailedReportAddress(value) {
  const text = str(value);
  return text.length >= 1 && text.length <= 250 && /[\p{L}\p{N}]/u.test(text);
}
function fallbackLocationProof(location, userId) {
  const payload = Buffer.from(JSON.stringify({ kind: 'unverified', location, userId: String(userId), expires: Date.now() + 3600000 })).toString('base64url');
  return payload + '.' + crypto.createHmac('sha256', locationProofKey).update(payload).digest('hex');
}
function verifyFallbackLocation(b, userId) {
  try {
    const [payload, signature] = str(b.locationFallbackProof).split('.');
    const expected = crypto.createHmac('sha256', locationProofKey).update(payload).digest('hex');
    if (!signature || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
    const v = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return v.kind === 'unverified' && v.userId === String(userId) && v.expires > Date.now() && v.location === str(b.location) && detailedReportAddress(v.location);
  } catch { return false; }
}
const reportLocationLimiter = rateLimit({ windowMs: 60000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many location checks. Please wait a minute.' } });
app.post('/api/reports/validate-location', auth, reportLocationLimiter, ar(async (req, res) => {
  const { latitude, longitude, query } = req.body || {};
  const reverse = latitude != null || longitude != null;
  if (reverse && (latitude == null || longitude == null || !inKL(latitude, longitude))) return res.status(400).json({ error: 'Location is outside the supported Kuala Lumpur region.' });
  if (!reverse && (!detailedReportAddress(query))) return res.status(400).json({ error: 'Enter an address or place name (up to 250 characters).' });
  try {
    const data = await reportGeocode({ format: 'jsonv2', addressdetails: '1', 'accept-language': 'en', ...(reverse ? { lat: String(latitude), lon: String(longitude) } : { q: str(query), countrycodes: 'my', viewbox: '101.55,3.3,101.8,3', bounded: '0', limit: '5' }) });
    const matches = (Array.isArray(data) ? data : [data]).filter(Boolean).map(row => reportLocationResult(row, req.session.user.id)).filter(Boolean);
    if (!matches.length) {
      const rows = (Array.isArray(data) ? data : [data]).filter(row => row?.lat && row?.lon);
      const outside = row => !inKL(row.lat, row.lon) || (row.address?.state && !/kuala lumpur/i.test(row.address.state));
      const allOutside = rows.length > 0 && rows.every(outside);
      // A search result outside KL does not prove that an ambiguous query refers to it.
      const normalize = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const queryText = ' ' + normalize(query) + ' ';
      const explicitlyOutside = allOutside && rows.every(row => {
        const a = row.address || {};
        return [a.state, a.city, a.town, a.municipality, a.state_district, a.county, a.village].some(value => {
          const name = normalize(value);
          return name.length >= 3 && !/kuala lumpur|malaysia/.test(name) && queryText.includes(' ' + name + ' ');
        });
      });
      if ((reverse && allOutside) || (!reverse && explicitlyOutside)) return res.status(400).json({ error: 'Location is outside the supported Kuala Lumpur region.' });
      const allowManual = !reverse && detailedReportAddress(query);
      return res.json({ matches: [], allowManual, locationFallbackProof: allowManual ? fallbackLocationProof(str(query), req.session.user.id) : '', message: allowManual ? 'Unable to automatically verify this address. You may enter the location manually.' : 'Location could not be detected. Please retry or enter an address.' });
    }
    res.set('Cache-Control', 'no-store').json({ matches });
  } catch { res.status(503).json({ error: 'Location validation is temporarily unavailable. Please retry.' }); }
}));

// Automatic report category classification
app.post(
  '/api/reports/predict-category',
  auth,
  ar(async (req, res) => {
    const description = str(req.body?.description);

    if (!description) {
      return res.status(400).json({
        error: 'Description is required.'
      });
    }

    try {
      const mlApiUrl =
        process.env.ML_API_URL || 'http://127.0.0.1:8000';

      const response = await fetch(
        `${mlApiUrl}/predict/report-category`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ description }),
          signal: AbortSignal.timeout(5000)
        }
      );

      if (!response.ok) {
        throw new Error('ML prediction failed.');
      }

      const prediction = await response.json();

      res.json(prediction);

    } catch (error) {
      console.error('Report classification failed:', error.message);

      res.status(503).json({
        error: 'Automatic classification is unavailable. Please select a category manually.'
      });
    }
  })
);

// Preliminary image screening: keep uploads in memory, not on disk.
const screeningUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 },
  fileFilter: (_req, image, cb) =>
    cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(image.mimetype)),
});

// Keep report photos in memory until validation is completed.
const reportUpload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 5,
    fields: 12,
    fieldSize: 64 * 1024
  },

  fileFilter: (_req, image, cb) => {
    const allowedTypes = [
      'image/jpeg',
      'image/png',
      'image/webp'
    ];

    if (!allowedTypes.includes(image.mimetype)) {
      return cb(
        Object.assign(
          new Error('Only JPEG, PNG and WebP photos are supported.'),
          { status: 400 }
        )
      );
    }

    cb(null, true);
  }
});

const reportSubmissionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false
});

const screeningLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
});

// Screen an uploaded image using the Python ML service.
async function screenReportImage(image, category) {
  if (!image?.buffer?.length) {
    throw Object.assign(
      new Error('The uploaded image is empty.'),
      { status: 400 }
    );
  }

  let response;
  let result;

  try {
    const data = new FormData();

    data.append(
      'image',
      new Blob(
        [image.buffer],
        { type: image.mimetype }
      ),
      image.originalname
    );

    data.append('selected_category', category);

    const mlApiUrl =
      process.env.ML_API_URL || 'http://127.0.0.1:8000';

    response = await fetch(
      `${mlApiUrl}/predict/image-relevance`,
      {
        method: 'POST',
        body: data,
        signal: AbortSignal.timeout(120000)
      }
    );

    result = await response.json();

  } catch (error) {
    console.error('Image screening failed:', error.message);

    throw Object.assign(
      new Error(
        'Image screening is temporarily unavailable. Please try again.'
      ),
      { status: 503 }
    );
  }

  // Handle invalid or corrupted images.
  if ([400, 422].includes(response.status)) {
    throw Object.assign(
      new Error(
        typeof result?.detail === 'string'
          ? result.detail
          : 'Invalid image or category.'
      ),
      { status: 400 }
    );
  }

  const validRelevance = [
    'relevant',
    'partially_relevant',
    'unrelated'
  ];

  const validCategories = [
    'Unsafe heat conditions',
    'Cooling centre issue',
    'Unrelated'
  ];

  // Validate the response received from the ML service.
  if (
    !response.ok ||
    !validRelevance.includes(result?.relevance) ||
    !validCategories.includes(result?.category) ||
    !Number.isFinite(result?.score) ||
    result.score < 0 ||
    result.score > 1 ||
    typeof result.reason !== 'string' ||
    result.allow_post !== (result.relevance !== 'unrelated')
  ) {
    throw Object.assign(
      new Error(
        'Image screening is temporarily unavailable. Please try again.'
      ),
      { status: 503 }
    );
  }

  return result;
}

app.post(
  '/api/reports/predict-image',
  auth,
  screeningLimiter,
  screeningUpload.single('image'),
  ar(async (req, res) => {
    const category = str(req.body?.selected_category);
    if (!['Unsafe heat conditions', 'Cooling centre issue'].includes(category)) {
      return res.status(400).json({ error: 'Invalid report category.' });
    }
    if (!req.file?.buffer?.length) {
      return res.status(400).json({ error: 'Upload a JPEG, PNG or WebP image.' });
    }
    try {
      const data = new FormData();
      data.append('image', new Blob([req.file.buffer], { type: req.file.mimetype }), req.file.originalname);
      data.append('selected_category', category);
      const mlApiUrl = process.env.ML_API_URL || 'http://127.0.0.1:8000';
      const response = await fetch(`${mlApiUrl}/predict/image-relevance`, {
        method: 'POST', body: data, signal: AbortSignal.timeout(120000),
      });
      const result = await response.json();
      if ([400, 422].includes(response.status)) {
        return res.status(400).json({ error: typeof result.detail === 'string' ? result.detail : 'Invalid image or category.' });
      }
      if (!response.ok || !['relevant', 'partially_relevant', 'unrelated'].includes(result.relevance)) {
        throw new Error('Invalid or unavailable ML response.');
      }
      res.set('Cache-Control', 'no-store').json(result);
    } catch (error) {
      console.error('Image screening failed:', error.message);
      res.status(503).json({ error: 'Image screening is temporarily unavailable. Please try again.' });
    }
  })
);

const MANUAL_REVIEW_LIMIT = 3;

// Count manual review requests made today (Malaysia time).
async function getManualReviewUsage(db, userId) {
  const result = await db.query(
    `SELECT COUNT(*)::int AS used
     FROM user_reports
     WHERE user_id = $1
       AND (
         manual_review_requested_at
         AT TIME ZONE 'Asia/Kuala_Lumpur'
       )::date = (
         NOW() AT TIME ZONE 'Asia/Kuala_Lumpur'
       )::date`,
    [userId]
  );

  return result.rows[0].used;
}

// Get remaining manual review requests.
app.get(
  '/api/reports/manual-review-quota',
  auth,
  ar(async (req, res) => {
    const used = await getManualReviewUsage(
      pool,
      req.session.user.id
    );

    res.set('Cache-Control', 'no-store').json({
      limit: MANUAL_REVIEW_LIMIT,
      used,
      remaining: Math.max(0, MANUAL_REVIEW_LIMIT - used)
    });
  })
);

app.post(
  '/api/reports',
  auth,
  reportSubmissionLimiter,
  reportUpload.array('images', 5),

  ar(async (req, res) => {
    const b = req.body;

    const category = str(b.category);
    const description = str(b.description);
    const location = str(b.location);
    const area = str(b.area);
    const manualReview = b.manual_review === 'true';
    const unverifiedLocation = b.location_unverified === 'true';

    const validCategories = [
      'Unsafe heat conditions',
      'Cooling centre issue'
    ];

    // 1. Validate report details
    if (!category || !description || !location) {
      return res.status(400).json({
        error: 'Category, description and location are required.'
      });
    }

    if (!validCategories.includes(category)) {
      return res.status(400).json({
        error: 'Invalid report category.'
      });
    }

    if (!REPORT_AREAS.includes(area)) {
      return res.status(400).json({
        error: 'Please select a valid incident area.'
      });
    }

    // 2. Validate coordinates and server-issued location proof
    if (unverifiedLocation ? (!verifyFallbackLocation(b, req.session.user.id) || str(b.latitude) || str(b.longitude) || str(b.locationProof)) : !verifyReportLocation(b, req.session.user.id)) return res.status(400).json({ error: 'Please validate the incident location again before submitting.' });
    const lat = toNum(b.latitude);
    const lon = toNum(b.longitude);

    if (
      (lat === null) !== (lon === null) ||
      (
        lat !== null &&
        (
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          !inKL(lat, lon)
        )
      )
    ) {
      return res.status(400).json({
        error: 'Provide valid coordinates within Kuala Lumpur.'
      });
    }

    // 3. Require at least one supporting photo
    const uploadedImages = req.files || [];

    if (
      uploadedImages.length < 1 ||
      uploadedImages.length > 5
    ) {
      return res.status(400).json({
        error: 'Please upload between one and five supporting photos.'
      });
    }

    // 4. Independently screen every submitted photo
    const assessments = [];

    for (let i = 0; i < uploadedImages.length; i++) {
      const assessment = await screenReportImage(
        uploadedImages[i],
        category
      );

      assessments.push(assessment);

      // Block unrelated photos during normal submission.
      if (
        assessment.relevance === 'unrelated' &&
        !manualReview
      ) {
        return res.status(422).json({
          error:
            `Photo ${i + 1} is unrelated. ` +
            'Remove, replace or request manual review.',

          code: 'UNRELATED_IMAGE',
          image_index: i
        });
      }
    }

    const hasUnrelated = assessments.some(
      item => item.relevance === 'unrelated'
    );

    // Manual review is only available for blocked reports.
    if (manualReview && !hasUnrelated) {
      return res.status(400).json({
        error:
          'All photos passed screening. Please publish normally.'
      });
    }

    // 5. Determine overall report relevance
    const overallRelevance = hasUnrelated
      ? 'unrelated'
      : assessments.some(
        item => item.relevance === 'partially_relevant'
      )
        ? 'partially_relevant'
        : 'relevant';

    const publicationStatus = manualReview
      ? 'under_review'
      : 'published';

    const generatedTitle = `${category} - ${location}`.slice(0, 200);


    // 6. Prepare image storage
    const imageUrls = [];
    const savedPaths = [];

    const extensions = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp'
    };

    let client;
    let committed = false;

    try {
      // Save photos only after successful AI screening
      for (const image of uploadedImages) {
        const filename =
          Date.now() + '-' +
          crypto.randomBytes(12).toString('hex') +
          extensions[image.mimetype];

        const fullPath = path.join(uploadDir, filename);

        const handle = await fs.promises.open(fullPath, 'wx');
        savedPaths.push(fullPath);

        try {
          await handle.writeFile(image.buffer);
        } finally {
          await handle.close();
        }

        imageUrls.push('/uploads/' + filename);
      }

      // 7. Start database transaction
      client = await pool.connect();

      await client.query('BEGIN');

      // Enforce the daily manual review limit.
      if (manualReview) {
        // Prevent simultaneous requests from bypassing the limit.
        await client.query(
          'SELECT id FROM users WHERE id = $1 FOR UPDATE',
          [req.session.user.id]
        );

        const used = await getManualReviewUsage(
          client,
          req.session.user.id
        );

        if (used >= MANUAL_REVIEW_LIMIT) {
          throw Object.assign(
            new Error(
              'You have reached your daily limit of 3 manual review requests. Please try again tomorrow.'
            ),
            { status: 429 }
          );
        }
      }

      // 8. Save report and overall AI assessment
      const result = await client.query(
        `INSERT INTO user_reports (
    user_id,
    title,
    category,
    description,
    location_text,
    area,
    latitude,
    longitude,
    image_url,
    ai_relevance,
    publication_status,
    published_at,
    manual_review_requested_at
  )
  VALUES (
    $1, $2, $3, $4, $5,
    $6, $7, $8, $9, $10,
    $11,
    CASE WHEN $12::boolean THEN NULL ELSE NOW() END,
    CASE WHEN $12::boolean THEN NOW() ELSE NULL END
  )
  RETURNING *`,
        [
          req.session.user.id,
          generatedTitle,
          category,
          description,
          location,
          area,
          lat,
          lon,
          imageUrls[0],
          overallRelevance,
          publicationStatus,
          manualReview
        ]
      );
      const report = result.rows[0];

      // 9. Save each image with its AI assessment
      for (let i = 0; i < imageUrls.length; i++) {
        const assessment = assessments[i];

        await client.query(
          `INSERT INTO report_images (
            report_id,
            image_url,
            ai_category,
            ai_relevance,
            ai_score,
            ai_reason
          )
          VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            report.id,
            imageUrls[i],
            assessment.category,
            assessment.relevance,
            assessment.score,
            assessment.reason
          ]
        );
      }

      // 10. Complete transaction
      await client.query('COMMIT');
      committed = true;

      res.status(201).json({
        ...report,
        images: imageUrls,
        image_assessments: assessments
      });

    } catch (error) {
      if (client && !committed) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          console.error(
            'Report rollback failed:',
            rollbackError.message
          );
        }
      }

      // Remove uploaded files if database saving failed
      if (!committed) {
        await Promise.allSettled(
          savedPaths.map(filePath =>
            fs.promises.unlink(filePath)
          )
        );
      }

      throw error;

    } finally {
      if (client) {
        client.release();
      }
    }
  })
);

// Community feed: expose only published reports and public-safe fields.
app.get('/api/reports/community', auth, ar(async (req, res) => {
  const result = await pool.query(`
    SELECT r.id, r.title, r.category, r.description, r.location_text,
           r.area, r.ai_relevance, r.published_at,
           (r.latitude IS NOT NULL AND r.longitude IS NOT NULL) AS location_has_coordinates,
           u.community_username, u.community_avatar,
           (r.user_id = $1) AS is_own_report,
           EXISTS(SELECT 1 FROM report_flags f WHERE f.report_id=r.id AND f.user_id=$1 AND f.active) AS flagged_by_me,
           (SELECT COUNT(*)::int FROM report_confirmations c WHERE c.report_id = r.id) AS confirmation_count,
           EXISTS(SELECT 1 FROM report_confirmations c WHERE c.report_id = r.id AND c.user_id = $1) AS confirmed_by_me,
           (r.status = 'approved' AND r.reviewed_at IS NOT NULL) AS admin_reviewed,
           COALESCE((SELECT array_agg(ri.image_url::text ORDER BY ri.id)
                     FROM report_images ri WHERE ri.report_id = r.id),
                    CASE WHEN r.image_url IS NOT NULL THEN ARRAY[r.image_url::text]
                         ELSE ARRAY[]::text[] END) AS images,
COALESCE(
    (SELECT jsonb_agg(
        jsonb_build_object(
            'image_url', ri.image_url,
            'relevance', ri.ai_relevance,
            'reason', ri.ai_reason
        ) ORDER BY ri.id
    )
    FROM report_images ri
    WHERE ri.report_id = r.id),
    '[]'::jsonb
) AS image_assessments
    FROM user_reports r JOIN users u ON u.id = r.user_id
    WHERE r.publication_status = 'published' AND (r.ai_relevance IN('relevant','partially_relevant') OR r.admin_review_override=TRUE)
    ORDER BY r.published_at DESC NULLS LAST, r.id DESC
  `, [req.session.user.id]);
  res.set('Cache-Control', 'no-store').json(result.rows);
}));

app.get(
  '/api/reports/mine',
  auth,
  ar(async (req, res) => {
    const result = await pool.query(
      `SELECT r.*,
        (SELECT COUNT(*)::int FROM report_confirmations c WHERE c.report_id = r.id) AS confirmation_count,
        COALESCE(
          (
            SELECT array_agg(
              ri.image_url::text ORDER BY ri.id
            )
            FROM report_images ri
            WHERE ri.report_id = r.id
          ),
          CASE
            WHEN r.image_url IS NOT NULL
            THEN ARRAY[r.image_url::text]
            ELSE ARRAY[]::text[]
          END
        ) AS images,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'image_url', ri.image_url, 'relevance', ri.ai_relevance
        ) ORDER BY ri.id) FROM report_images ri WHERE ri.report_id = r.id), '[]'::jsonb) AS image_assessments
      FROM user_reports r
      WHERE r.user_id = $1
      ORDER BY r.created_at DESC`,
      [req.session.user.id]
    );

    res.json(result.rows);
  })
);

// Idempotent confirmation and undo; lock the report during changes.
for (const method of ['put', 'delete']) {
  app[method]('/api/reports/:id/confirmation', auth, ar(async (req, res) => {
    const id = req.params.id;
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
      return res.status(400).json({ error: 'Invalid report ID.' });
    }
    const userId = req.session.user.id;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const report = await client.query('SELECT user_id, publication_status FROM user_reports WHERE id=$1 FOR UPDATE', [id]);
      const row = report.rows[0];
      if (!row || row.publication_status !== 'published') throw Object.assign(new Error('Published report not found.'), { status: 404 });
      if (String(row.user_id) === String(userId)) throw Object.assign(new Error('You cannot confirm your own report.'), { status: 403 });
      if (method === 'put') {
        const existing = await client.query('SELECT 1 FROM report_flags WHERE report_id=$1 AND user_id=$2 AND active=TRUE', [id, userId]);
        if (existing.rowCount) throw Object.assign(new Error('Undo your flag before confirming this report.'), { status: 409 });
        await client.query('INSERT INTO report_confirmations(report_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [id, userId]);
      } else {
        await client.query('DELETE FROM report_confirmations WHERE report_id=$1 AND user_id=$2', [id, userId]);
      }
      const result = await client.query('SELECT (SELECT COUNT(*)::int FROM report_confirmations WHERE report_id=$1) AS confirmation_count, EXISTS(SELECT 1 FROM report_flags WHERE report_id=$1 AND user_id=$2 AND active=TRUE) AS flagged_by_me', [id, userId]);
      await client.query('COMMIT');
      res.set('Cache-Control', 'no-store').json({ ...result.rows[0], confirmed_by_me: method === 'put' });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }));
}

// Community moderation: serialize flags and publication changes per report.
app.post('/api/reports/:id/flag', auth, ar(async (req, res) => {
  const id = req.params.id;
  const userId = req.session.user.id;
  const reason = str(req.body?.reason), details = str(req.body?.details);
  if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n)
    return res.status(400).json({ error: 'Invalid report ID.' });
  if (!['false_information', 'incorrect_location', 'outdated_information', 'misleading_photo', 'spam_inappropriate'].includes(reason) || details.length > 500)
    return res.status(400).json({ error: 'Select a valid reason and use at most 500 characters.' });
  res.status(201).json(await createFlagService(pool)({ reportId: id, userId, reason, details }));
}));

// Withdraw an active flag only while the report is published.
app.delete('/api/reports/:id/flag', auth, ar(async (req, res) => {
  const id = req.params.id, userId = req.session.user.id;
  if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n)
    return res.status(400).json({ error: 'Invalid report ID.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [report] } = await client.query('SELECT user_id,publication_status FROM user_reports WHERE id=$1 FOR UPDATE', [id]);
    if (!report || report.publication_status !== 'published') throw Object.assign(new Error('Published report not found.'), { status: 404 });
    if (String(report.user_id) === String(userId)) throw Object.assign(new Error('You cannot flag your own report.'), { status: 403 });
    await client.query('UPDATE report_flags SET active=FALSE,resolved_at=NOW() WHERE report_id=$1 AND user_id=$2 AND active=TRUE', [id, userId]);
    const { rows: [result] } = await client.query('SELECT (SELECT COUNT(*)::int FROM report_confirmations WHERE report_id=$1) AS confirmation_count, EXISTS(SELECT 1 FROM report_confirmations WHERE report_id=$1 AND user_id=$2) AS confirmed_by_me', [id, userId]);
    await client.query('COMMIT');
    res.set('Cache-Control', 'no-store').json({ ...result, flagged_by_me: false });
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}));

// Admin-only queue: the teammate can poll this endpoint for notifications.
app.get('/api/admin/reports/flagged', auth, admin, ar(async (_req, res) => {
  const result = await pool.query(`SELECT r.id,r.title,r.category,r.description,r.location_text,r.area,r.image_url,r.updated_at,
    (SELECT COUNT(*)::int FROM report_flags f WHERE f.report_id=r.id AND f.active) AS flag_count,
    (SELECT json_agg(json_build_object('reason',f.reason,'details',f.details,'created_at',f.created_at) ORDER BY f.created_at) FROM report_flags f WHERE f.report_id=r.id AND f.active) AS flags,
    COALESCE((SELECT array_agg(i.image_url::text ORDER BY i.id) FROM report_images i WHERE i.report_id=r.id),CASE WHEN r.image_url IS NOT NULL THEN ARRAY[r.image_url::text] ELSE ARRAY[]::text[] END) AS images
    FROM user_reports r WHERE r.publication_status='removed' AND r.removal_reason='community_flags' ORDER BY r.updated_at DESC`);
  res.set('Cache-Control', 'no-store').json(result.rows);
}));

registerReportModeration(app, { auth, admin, ar, upload, str, file });

registerCommunityTranslation(app, {
  auth, ar, pool, rateLimit, translateToEnglish
});
app.post(
  '/api/admin/reports/:id/translate',
  auth,
  admin,
  ar(async (req, res) => {
    const result = await pool.query(
      `SELECT description
       FROM user_reports
       WHERE id = $1`,
      [req.params.id]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        error: 'Report not found.',
      });
    }

    try {
      const translation = await translateToEnglish(
        result.rows[0].description,
        req.body?.language === 'auto'
          ? undefined
          : req.body?.language,
        req.body?.targetLanguage || 'en'
      );

      res.json(translation);
    } catch (error) {
      res.status(422).json({
        error: error.message,
      });
    }
  })
);
/* ==========================================================================
   Dashboards
   ========================================================================== */

app.get(
  '/api/admin/dashboard',
  auth,
  admin,
  ar(async (_req, res) => {
    const [centres, reports, users, heat, riskLevels, hotspots] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int total,
                COUNT(*) FILTER(WHERE c.status='open' AND c.verified AND ai.passed AND c.source_auto_published=TRUE AND c.ai_approved_run_id=ai.run_id AND NOT ${EXPIRED_SQL})::int open,
                COUNT(*) FILTER(WHERE NOT(c.verified AND c.source_auto_published AND COALESCE(ai.passed,FALSE)
                                 AND c.ai_approved_run_id=ai.run_id AND NOT ${EXPIRED_SQL}))::int attention
           FROM cooling_centres c LEFT JOIN centre_ai_eligibility ai ON ai.centre_id=c.id`
      ),
      pool.query(
        `SELECT COUNT(*)::int total,
                COUNT(*) FILTER(WHERE publication_status='under_review')::int pending,
                COUNT(*) FILTER(WHERE publication_status='published')::int approved,
                COUNT(*) FILTER(WHERE publication_status='rejected')::int rejected
           FROM user_reports`
      ),
      pool.query("SELECT COUNT(*)::int total FROM users WHERE role='user'"),
      pool.query(
        `SELECT ROUND(AVG(feels_like_c)::numeric,1)::float avg_feels_like,
                ROUND(MAX(feels_like_c)::numeric,1)::float max_feels_like,
                MAX(observed_at) last_reading
           FROM feels_like_readings WHERE observed_at>NOW()-INTERVAL '24 hours'`
      ),
      pool.query(
        "SELECT risk_level,COUNT(*)::int count FROM feels_like_readings WHERE observed_at>NOW()-INTERVAL '7 days' GROUP BY risk_level"
      ),
      pool.query(
        "SELECT location_text,COUNT(*)::int count FROM user_reports WHERE status='approved' GROUP BY location_text ORDER BY count DESC LIMIT 5"
      ),
    ]);

    res.json({
      centres: centres.rows[0],
      reports: reports.rows[0],
      users: users.rows[0],
      heat: heat.rows[0],
      riskLevels: riskLevels.rows,
      hotspots: hotspots.rows,
    });
  })
);

app.get(
  '/api/dashboard/public',
  ar(async (_req, res) => {
    const [heat, riskLevels, reports] = await Promise.all([
      pool.query(
        "SELECT ROUND(AVG(feels_like_c)::numeric,1)::float avg_feels_like,MAX(observed_at) last_reading FROM feels_like_readings WHERE observed_at>NOW()-INTERVAL '24 hours'"
      ),
      pool.query(
        "SELECT risk_level,COUNT(*)::int count FROM feels_like_readings WHERE observed_at>NOW()-INTERVAL '7 days' GROUP BY risk_level"
      ),
      pool.query("SELECT COUNT(*)::int total FROM user_reports WHERE publication_status='published' AND (ai_relevance IN('relevant','partially_relevant') OR admin_review_override=TRUE)"),
    ]);
    res.json({ heat: heat.rows[0], riskLevels: riskLevels.rows, approvedReports: reports.rows[0].total });
  })
);

/* ==========================================================================
   Feature modules (routes live in their own files)
   ========================================================================== */

registerAdminFeatures(app, { auth, admin, ar, upload, str, file });
registerCentreSyncRoutes(app, { auth, admin, ar });
registerVenueAIRoutes(app, { auth, admin, ar, root: uploadDir });
registerForecastRoutes(app, { auth, admin, ar });
registerEmailAuth(app, { ar, str }); // verify-email, resend-verification, forgot-password, reset-password
registerAccountFeatures(app, { auth, ar, str, upload, userSafe, uploadDir }); // avatar, preferences, favourites, feedback

/* ==========================================================================
   Error handler + start
   ========================================================================== */

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'The requested API service could not be found.', code: 'API_ROUTE_NOT_FOUND' });
});

app.use((err, _req, res, _next) => {
  console.error(err.stack || err.message);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image limit is 5 MB.' : 'Image upload failed.' });
  }
  if (err.message === 'Unexpected field') return res.status(400).json({ error: 'Unexpected upload field.' });
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error. Check the API terminal.' });
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  verifyMailer();
  const server = app.listen(PORT, () => console.log(`HeatSafe KL API running on http://localhost:${PORT}`));
  const discovery = createCentreSyncService();
  const automation = startVenueAutomation({ discover: () => discovery.run() });
  server.on('close', () => automation.stop());
}
