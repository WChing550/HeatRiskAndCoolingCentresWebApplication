import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { pool } from './db.js';
import { sendMail } from './mailer.js';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

const VERIFY_MINUTES = 30;      // verification link valid for 30 minutes
const RESET_MINUTES = 30;       // reset link valid for 30 minutes

const clientUrl = () => (process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
const sha256 = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const validTracking = t => typeof t === 'string' && /^[a-f0-9]{64}$/.test(t);

/* ---------- tokens: only a SHA-256 hash is stored, the raw token only goes in the email ---------- */

async function issueToken(db, userId, purpose, minutes, tracking) {
  const recent = await db.query(`SELECT 1 FROM email_tokens WHERE user_id=$1 AND purpose=$2
    AND expires_at - make_interval(mins => $3::int) > NOW() - interval '60 seconds'
    AND expires_at <= NOW() + make_interval(mins => $3::int) LIMIT 1`, [userId, purpose, minutes]);
  if (recent.rowCount) return null;
  // one active token per user per purpose
  await db.query('DELETE FROM email_tokens WHERE user_id=$1 AND purpose=$2', [userId, purpose]);
  const token = crypto.randomBytes(32).toString('hex');
  await db.query(
    "INSERT INTO email_tokens(user_id,purpose,token_hash,expires_at,tracking_hash) VALUES($1,$2,$3,NOW()+make_interval(mins => $4::int),$5)",
    [userId, purpose, sha256(token), minutes, validTracking(tracking) ? sha256(tracking) : null]
  );
  return token;
}

// Atomic + single-use: marks the token used and returns the user id, or null if invalid/expired/used.
async function consumeToken(db, token, purpose) {
  const r = await db.query(
    'UPDATE email_tokens SET used_at=NOW() WHERE token_hash=$1 AND purpose=$2 AND used_at IS NULL AND expires_at>NOW() RETURNING user_id',
    [sha256(token || ''), purpose]
  );
  return r.rowCount ? r.rows[0].user_id : null;
}

/* ---------- email templates ---------- */

function template({ heading, intro, button, link, note }) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f1ec;font-family:Arial,Helvetica,sans-serif;color:#1d1d1b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px">
      <tr><td style="font-size:13px;letter-spacing:2px;color:#216d69;font-weight:bold">HEATSAFE KL</td></tr>
      <tr><td style="font-size:22px;font-weight:bold;padding:12px 0 8px">${esc(heading)}</td></tr>
      <tr><td style="font-size:15px;line-height:1.5;padding-bottom:20px">${esc(intro)}</td></tr>
      <tr><td><a href="${esc(link)}" style="display:inline-block;background:#216d69;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">${esc(button)}</a></td></tr>
      <tr><td style="font-size:12px;color:#666;padding-top:20px;line-height:1.5">${esc(note)}<br><br>If the button does not work, copy this link into your browser:<br><span style="word-break:break-all">${esc(link)}</span></td></tr>
    </table>
  </td></tr></table></body></html>`;
}

/* ---------- senders (exported: register route in index.js calls sendVerification) ---------- */

export async function sendVerification(user, tracking) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const active = await db.query("SELECT id FROM users WHERE id=$1 AND account_status='active' AND email_verified=FALSE FOR UPDATE", [user.id]);
    if (!active.rowCount) { await db.query('ROLLBACK'); return; }
    const token = await issueToken(db, user.id, 'verify', VERIFY_MINUTES, tracking);
    if (!token) { await db.query('ROLLBACK'); return; }
  const link = `${clientUrl()}/?verify=${token}`;
  await sendMail({
    to: user.email,
    subject: 'Verify your HeatSafe KL email',
    text: `Hi ${user.full_name}, verify your email to activate your HeatSafe KL account (valid 30 minutes): ${link}`,
    html: template({
      heading: 'Verify your email',
      intro: 'Please confirm your email address to activate your HeatSafe KL account.',
      button: 'Verify email',
      link,
      note: 'This link is valid for 30 minutes and can only be used once. If you did not create this account, you can ignore this email.',
    }),
  });
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}

async function sendReset(user, tracking) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const active = await db.query("SELECT id FROM users WHERE id=$1 AND account_status='active' FOR UPDATE", [user.id]);
    if (!active.rowCount) { await db.query('ROLLBACK'); return; }
    const token = await issueToken(db, user.id, 'reset', RESET_MINUTES, tracking);
    if (!token) { await db.query('ROLLBACK'); return; }
  const link = `${clientUrl()}/?token=${token}`;
  await sendMail({
    to: user.email,
    subject: 'Reset your HeatSafe KL password',
    text: `Reset your HeatSafe KL password (valid ${RESET_MINUTES} minutes): ${link}`,
    html: template({
      heading: 'Reset your password',
      intro: 'We received a request to reset the password for your HeatSafe KL account.',
      button: 'Reset password',
      link,
      note: `This link is valid for ${RESET_MINUTES} minutes and can be used once. If you did not request this, you can ignore this email - your password will not change.`,
    }),
  });
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
}

/* ---------- routes ---------- */

export function registerEmailAuth(app, { ar, str }) {
  // Strict limit on anything that sends mail, so nobody can burn your Gmail quota.
  const mailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: 'EMAIL_RATE_LIMIT', error: 'Too many requests. Please try again in a few minutes.' },
  });
  const cooldown = () => rateLimit({ windowMs: 60000, limit: 1, standardHeaders: true, legacyHeaders: false,
    message: { code: 'EMAIL_COOLDOWN', error: 'Please wait 60 seconds before requesting another link.' } });
  const verifyCooldown = cooldown(), resetCooldown = cooldown();
  const tokenLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again later.' },
  });

  // Polling capability is independent of the email-link token and cannot reset an account.
  const statusLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
  app.post('/api/auth/email-flow-status', statusLimiter, ar(async (q, s) => {
    s.set('Cache-Control', 'no-store');
    const { tracking, purpose } = q.body;
    if (!validTracking(tracking) || !['verify', 'reset'].includes(purpose)) return s.status(400).json({ error: 'Invalid tracking request.' });
    const r = await pool.query('SELECT 1 FROM email_tokens WHERE tracking_hash=$1 AND purpose=$2 AND used_at IS NOT NULL AND expires_at>NOW() LIMIT 1', [sha256(tracking), purpose]);
    s.json({ completed: r.rowCount > 0 });
  }));

  // Consume and apply in one transaction, so polling never reports a failed update as success.
  app.post('/api/auth/verify-email', tokenLimiter, ar(async (q, s) => {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const userId = await consumeToken(db, str(q.body.token), 'verify');
      if (!userId) {
        const { rows: [token] } = await db.query(`SELECT t.used_at, t.expires_at <= NOW() AS expired, u.email_verified, u.account_status
          FROM email_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.purpose='verify'`, [sha256(str(q.body.token))]);
        await db.query('ROLLBACK');
        if (token?.used_at && token.email_verified && token.account_status === 'active') return s.json({ alreadyVerified: true });
        if (token?.expired && token.account_status === 'active') return s.status(400).json({ code: 'VERIFY_EXPIRED', error: 'This verification link has expired. Please request a new link.' });
        return s.status(400).json({ code: 'VERIFY_INVALID', error: 'This verification link is invalid or has been replaced. Check your latest email or request a new link.' });
      }
      const result = await db.query("UPDATE users SET email_verified=TRUE,updated_at=NOW() WHERE id=$1 AND account_status='active' RETURNING email", [userId]);
      if (!result.rowCount) { await db.query('ROLLBACK'); return s.status(400).json({ error: 'Account is unavailable.' }); }
      await db.query('COMMIT');
      s.json({ message: 'Email verified. You can now sign in.', email: result.rows[0].email });
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
  }));

  // "Resend verification email" (accepts email or username; same answer whether or not it exists)
  app.post('/api/auth/resend-verification', verifyCooldown, mailLimiter, ar(async (q, s) => {
    const login = str(q.body.login || q.body.email).toLowerCase();
    if (login) {
      const r = await pool.query(
        "SELECT * FROM users WHERE (LOWER(email)=$1 OR LOWER(username)=$1) AND email_verified=FALSE AND account_status='active' LIMIT 1",
        [login]
      );
      console.info('[mail] verification resend request accepted for processing');
      if (r.rowCount) sendVerification(r.rows[0], q.body.tracking).catch((e) => console.error('[mail] resend verification failed:', e.message));
    }
    s.json({ message: 'If that account needs verification, a new link has been sent. Please check your inbox.' });
  }));

  // "Forgot password?" - never reveals whether the email is registered
  app.post('/api/auth/forgot-password', resetCooldown, mailLimiter, ar(async (q, s) => {
    const email = str(q.body.email).toLowerCase();
    if (!EMAIL_REGEX.test(email)) return s.status(400).json({ error: 'Please enter a valid email address.' });
    const r = await pool.query("SELECT * FROM users WHERE LOWER(email)=$1 AND account_status='active' LIMIT 1", [email]);
    // not awaited on purpose: response time is the same for registered and unregistered emails
    console.info('[mail] reset request accepted for processing');
    if (r.rowCount) sendReset(r.rows[0], q.body.tracking).catch((e) => console.error('[mail] reset email failed:', e.message));
    s.json({ message: 'If that email is registered, a reset link has been sent.' });
  }));

  app.post('/api/auth/check-reset-token', tokenLimiter, ar(async (q, s) => {
    s.set('Cache-Control', 'no-store');
    const r = await pool.query(`SELECT t.used_at, t.expires_at > NOW() AS valid_time, u.account_status
      FROM email_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.purpose='reset'`, [sha256(str(q.body.token))]);
    const t = r.rows[0];
    if (!t || t.used_at || !t.valid_time || t.account_status !== 'active') return s.status(400).json({ code: 'RESET_LINK_INVALID', error: t?.used_at ? 'This reset link has already been used.' : 'This reset link is invalid or has expired.' });
    s.json({ valid: true });
  }));

  // Submit the new password from the reset link
  app.post('/api/auth/reset-password', tokenLimiter, ar(async (q, s) => {
    const password = String(q.body.password || '');
    if (!PASSWORD_REGEX.test(password)) {
      return s.status(400).json({ error: 'Password must be at least 8 characters with an uppercase letter, a lowercase letter and a number.' });
    }
    const hash = await bcrypt.hash(password, 12);
    const db = await pool.connect();
    let userId, email;
    try {
      await db.query('BEGIN');
      userId = await consumeToken(db, str(q.body.token), 'reset');
      if (!userId) { await db.query('ROLLBACK'); return s.status(400).json({ code: 'RESET_LINK_INVALID', error: 'This reset link is invalid, expired or already used. Please request a new one.' }); }
      const result = await db.query("UPDATE users SET password_hash=$1,email_verified=TRUE,updated_at=NOW() WHERE id=$2 AND account_status='active' RETURNING email", [hash, userId]);
      if (!result.rowCount) { await db.query('ROLLBACK'); return s.status(400).json({ error: 'Account is unavailable.' }); }
      email = result.rows[0].email;
      // Retain the consumed token until expiry for status polling; it cannot be reused.
      await db.query("DELETE FROM email_tokens WHERE user_id=$1 AND purpose='reset' AND used_at IS NULL", [userId]);
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
    await pool.query("DELETE FROM user_sessions WHERE (sess->'user'->>'id')=$1", [String(userId)]).catch(() => {});
    s.json({ message: 'Password reset successfully. Please sign in with your new password.', email });
  }));
}
