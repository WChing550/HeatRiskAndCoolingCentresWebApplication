import React, { useState, useEffect, useRef } from 'react';
import { Sun, ArrowUpRight, Eye, EyeOff, Mail, CheckCircle2, AlertCircle, LoaderCircle } from 'lucide-react';
import { api } from '../../lib/api.js';
import ClimateArt from '../../components/ClimateArt.jsx';
import { Field } from '../../components/Shared.jsx';
import ThemeToggle from '../../components/ThemeToggle.jsx';
import './verification.css';

// Share the in-flight request across StrictMode effect replays.
let verificationRequest;
const makeTracking = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const COPY = {
  login: { title: 'Welcome back', sub: 'Sign in to access heat insights and your reports.', button: 'Sign in' },
  register: { title: 'Create your account', sub: 'Join the community and help keep KL safer.', button: 'Create account' },
  forgot: { title: 'Forgot your password?', sub: "Enter your email and we'll send you a link to reset it.", button: 'Send reset link' },
  'request-verification': { title: 'Request a new verification link', sub: 'Enter your email or username to receive a new verification link.', button: 'Send verification link' },
  reset: { title: 'Set a new password', sub: 'Choose a new password for your account.', button: 'Reset password' },
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

// Password input with a show/hide (eye) button. Each field keeps its own visibility state.
function PasswordInput({ error, ...inputProps }) {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <div className="pw-wrap">
        <input {...inputProps} aria-invalid={!!error} aria-describedby={error ? `auth-error-${inputProps.name}` : undefined} type={visible ? 'text' : 'password'} />
        <button
          type="button"
          className="pw-toggle"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          title={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {error && <span className="field-error" id={`auth-error-${inputProps.name}`} role="alert">{error}</span>}
    </>
  );
}

function Auth({ home, mode, setMode, done, guest, initialError = '' }) {
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    username: '',
    login: '',
    password: '',
    confirmPassword: '',
  });

  // Track field-specific errors
  const [fieldErrors, setFieldErrors] = useState({});
  const emailRequest = useRef(0);
  const emailConflict = useRef('');
  const [checkingEmail, setCheckingEmail] = useState(false);
  const usernameRequest = useRef(0);
  const usernameConflict = useRef('');
  const [checkingUsername, setCheckingUsername] = useState(false);
  const [error, setError] = useState(initialError);
  useEffect(() => { if (initialError) setError(initialError); }, [initialError]);
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendUntil, setResendUntil] = useState(() => { try { return Number(localStorage.getItem('heatsafe:emailCooldown')) || 0; } catch { return 0; } });
  const [now, setNow] = useState(Date.now());
  const remaining = Math.max(0, Math.ceil((resendUntil - now) / 1000));
  function startCooldown(seconds = 60) {
    const time = Date.now(); setNow(time); setResendUntil(time + seconds * 1000); try { localStorage.setItem('heatsafe:emailCooldown', String(time + seconds * 1000)); } catch {}
  }
  useEffect(() => {
    if (!resendUntil) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [resendUntil]);
  function resendError(err) {
    if (err.code === 'EMAIL_COOLDOWN') { startCooldown(err.retryAfter || 60); setError(err.message); } else if (err.code === 'EMAIL_RATE_LIMIT' || /too many requests/i.test(err.message || '')) {
      startCooldown(900);
      setError('Too many email requests. Please wait before trying again.');
    } else setError(err.message);
  }
  // When set, a "Resend verification email" button is shown (value = email or username to resend to)
  const [resendLogin, setResendLogin] = useState('');
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.search).get('token') || ''
  );

  const [resetState, setResetState] = useState('loading');
  const [verificationState, setVerificationState] = useState('loading');
  const [resendTarget, setResendTarget] = useState('');
  const [tracking, setTracking] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const isResetWaiting = mode === 'check-reset-email';
  const isResetDone = mode === 'reset-success';
  const isVerification = mode === 'verify';
  const isPending = mode === 'check-email';
  const isRegister = mode === 'register';
  const isLogin = mode === 'login';
  const isForgot = mode === 'forgot';
  const isRequestVerification = mode === 'request-verification';
  const isReset = mode === 'reset';
  const copy = COPY[mode] || COPY.login;

  useEffect(() => {
    if (!resetToken) return;
    setMode('reset');
    setResetState('loading');
    let active = true;
    api('/auth/check-reset-token', { method: 'POST', body: JSON.stringify({ token: resetToken }) })
      .then(() => { if (active) setResetState('valid'); })
      .catch(err => { if (active) { setResetState('failed'); setError(err.message); } });
    return () => { active = false; };
  }, [resetToken]);

  // Verify only when the email-link route is opened.
  useEffect(() => {
    if (!isVerification) return;
    const url = new URL(window.location.href);
    const token = url.searchParams.get('verify');
    if (token) {
      url.searchParams.delete('verify');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      verificationRequest = api('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) });
    }
    let active = true;
    if (!verificationRequest) {
      setVerificationState('failed');
      setError('Please open the verification link from your email.');
      return;
    }
    verificationRequest.then(data => {
      if (!active) return;
      setVerificationState(data.alreadyVerified ? 'already' : 'verified');
      setForm(prev => ({ ...prev, login: data.email || '' }));
    }).catch(err => {
      if (active) { setVerificationState(err.code === 'VERIFY_EXPIRED' ? 'expired' : err.code === 'VERIFY_INVALID' ? 'invalid' : 'failed'); setError(err.message); }
    });
    return () => { active = false; };
  }, [isVerification]);

  // The server confirms completion even when Gmail opens another browser profile.
  useEffect(() => {
    if ((!isPending && !isResetWaiting) || !tracking) return;
    let active = true, running = false;
    const started = Date.now();
    const limit = 30 * 60000;
    const check = async () => {
      if (!active || running || Date.now() - started >= limit) return;
      running = true;
      try {
        const data = await api('/auth/email-flow-status', { method: 'POST', body: JSON.stringify({ tracking, purpose: isPending ? 'verify' : 'reset' }) });
        if (!active || !data.completed) return;
        setForm(prev => ({ ...prev, login: isPending ? resendTarget : resetEmail, password: '', confirmPassword: '' }));
        setError(''); setFieldErrors({}); setResendLogin('');
        setSuccess(isPending ? 'Email verified successfully. You can now sign in.' : 'Password reset successfully. Please sign in with your new password.');
        setMode('login');
      } catch { /* temporary network failure: retry on next poll */ }
      finally { running = false; }
    };
    check();
    const timer = setInterval(check, 4000);
    window.addEventListener('focus', check);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', check); };
  }, [isPending, isResetWaiting, tracking, resendTarget, resetEmail, setMode]);

  function handleChange(event) {
    const { name, value } = event.target;
    if (name === 'email') {
      emailRequest.current += 1;
      emailConflict.current = '';
      setCheckingEmail(false);
    }
    if (name === 'username') {
      usernameRequest.current += 1;
      usernameConflict.current = '';
      setCheckingUsername(false);
    }
    const next = { ...form, [name]: value };
    setForm(next);
    const errors = getErrors(next);
    setFieldErrors(prev => ({ ...prev,
      ...(prev[name] ? { [name]: errors[name] || '' } : {}),
      ...(name === 'password' && next.confirmPassword ? { confirmPassword: errors.confirmPassword || '' } : {})
    }));
  }

  async function handleBlur(event) {
    const { name } = event.target;
    if (!isRegister && !isForgot && !isReset) return;
    const message = getErrors(form)[name];
    setFieldErrors(prev => ({ ...prev, [name]: message || '' }));
    if (isRegister && name === 'email' && !message) {
      const email = form.email.trim().toLowerCase();
      const request = ++emailRequest.current;
      setCheckingEmail(true);
      try {
        const data = await api('/auth/check-email', { method: 'POST', body: JSON.stringify({ email }), signal: AbortSignal.timeout(10000) });
        if (request !== emailRequest.current) return;
        emailConflict.current = data.available === false ? email : '';
        setFieldErrors(prev => ({ ...prev, email: data.available === false ? 'This email is already registered. Please use another email address.' : '' }));
      } catch {
        // Registration still checks uniqueness if the preliminary request fails.
        if (request === emailRequest.current && emailConflict.current === email)
          setFieldErrors(prev => ({ ...prev, email: 'This email is already registered. Please use another email address.' }));
      } finally {
        if (request === emailRequest.current) setCheckingEmail(false);
      }
      return;
    }
    if (!isRegister || name !== 'username' || message) return;
    const username = form.username.trim();
    const request = ++usernameRequest.current;
    setCheckingUsername(true);
    try {
      const data = await api('/auth/check-username', {
        method: 'POST', body: JSON.stringify({ username })
      });
      if (request !== usernameRequest.current) return;
      usernameConflict.current = data.available === false ? username.toLowerCase() : '';
      setFieldErrors(prev => ({ ...prev, username: data.available === false
        ? 'This username is already taken. Please choose another.' : '' }));
    } catch {
      // If the preliminary check fails, registration still validates uniqueness.
    } finally {
      if (request === usernameRequest.current) setCheckingUsername(false);
    }
  }

  function changeMode(next) {
    emailRequest.current += 1;
    emailConflict.current = '';
    setCheckingEmail(false);
    usernameRequest.current += 1;
    usernameConflict.current = '';
    setCheckingUsername(false);
    if (next !== 'reset' && resetToken) { setResetToken(''); const url = new URL(window.location.href); url.searchParams.delete('token'); window.history.replaceState({}, '', url.pathname + url.search + url.hash); }
    setMode(next);
    setError('');
    setSuccess('');
    setFieldErrors({});
    setResendLogin('');
  }

  // Perform per-field validation
  function getErrors(form) {
    const errors = {};

    if (isRegister) {
      if (!form.fullName.trim()) {
        errors.fullName = 'Please enter your full name.';
      } else if (!/^(?=.{2,60}$)\p{L}[\p{L}\p{M}]*(?: +\p{L}[\p{L}\p{M}]*)*(?: +[Aa]\/[LlPp] +\p{L}[\p{L}\p{M}]*(?: +\p{L}[\p{L}\p{M}]*)*)?$/u.test(form.fullName.trim())) {
        errors.fullName = 'Please enter a valid full name (2–60 characters).';
      }

      if (!form.username.trim()) {
        errors.username = 'Please enter a username.';
      } else if (!USERNAME_REGEX.test(form.username.trim())) {
        errors.username = 'Use 3–20 characters with letters, numbers or underscores only.';
      }

      if (!form.email.trim()) {
        errors.email = 'Please enter your email.';
      } else if (!EMAIL_REGEX.test(form.email.trim())) {
        errors.email = 'Enter a valid email address, e.g. name@example.com.';
      }

      if (!form.password) {
        errors.password = 'Please enter a password.';
      } else if (!PASSWORD_REGEX.test(form.password)) {
        errors.password = 'Use at least 8 characters, including uppercase, lowercase and a number.';
      }

      if (!form.confirmPassword) {
        errors.confirmPassword = 'Please confirm your password.';
      } else if (form.password !== form.confirmPassword) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }

    if (isReset) {
      if (!form.password) {
        errors.password = 'Please enter a new password.';
      } else if (!PASSWORD_REGEX.test(form.password)) {
        errors.password = 'Use at least 8 characters, including uppercase, lowercase and a number.';
      }

      if (!form.confirmPassword) {
        errors.confirmPassword = 'Please confirm your password.';
      } else if (form.password !== form.confirmPassword) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }

    if (isForgot) {
      if (!form.email.trim()) errors.email = 'Please enter your email.';
      else if (!EMAIL_REGEX.test(form.email.trim())) errors.email = 'Enter a valid email address, e.g. name@example.com.';
    }

    if (isRequestVerification && !form.login.trim()) errors.login = 'Please enter your email or username.';

    if (isLogin) {
      if (!form.login.trim()) errors.login = 'Please enter your email or username.';
      if (!form.password) errors.password = 'Please enter your password.';
    }

    return errors;
  }

  function validateForm() {
    const errors = getErrors(form);
    if (isRegister && usernameConflict.current && usernameConflict.current === form.username.trim().toLowerCase()) {
      errors.username = 'This username is already taken. Please choose another.';
    }
    if (isRegister && emailConflict.current && emailConflict.current === form.email.trim().toLowerCase()) {
      errors.email = 'This email is already registered. Please use another email address.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy || (isRegister && (checkingUsername || checkingEmail)) || ((isForgot || isRequestVerification) && remaining) || (isReset && resetState !== 'valid')) return;
    setError('');
    setSuccess('');
    setResendLogin('');

    if (!validateForm()) return;

    setBusy(true);

    try {
      if (isRegister) {
        const tracking = makeTracking();
        setTracking(tracking);
        const payload = {
          tracking,
          fullName: form.fullName.trim(),
          email: form.email.trim().toLowerCase(),
          username: form.username.trim(),
          password: form.password,
        };

        const data = await api('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
        startCooldown(); setMode('check-email');
        setResendTarget(payload.email);
        setForm((prev) => ({ ...prev, login: payload.email, password: '', confirmPassword: '' }));
        // The server tells us whether the verification email went out
        if (data.emailSent === false) setError('Account created, but the email could not be sent. Please request a new link below.');
      } else if (isRequestVerification) {
        const login = form.login.trim().toLowerCase();
        const nextTracking = makeTracking();
        await api('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ login, tracking: nextTracking }) });
        startCooldown(); setTracking(nextTracking); setResendTarget(login);
        setForm(prev => ({ ...prev, email: login, password: '', confirmPassword: '' }));
        setMode('check-email');
      } else if (isForgot) {
        const email = form.email.trim().toLowerCase();
        const tracking = makeTracking();
        await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email, tracking }) });
        startCooldown(); setTracking(tracking); setResetEmail(email); setMode('check-reset-email');
      } else if (isReset) {
        const data = await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: resetToken, password: form.password }) });
        const url = new URL(window.location.href); url.searchParams.delete('token');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        setResetToken('');
        setForm(prev => ({ ...prev, login: data.email || '', password: '', confirmPassword: '' }));
        setMode('reset-success');
      } else {
        const data = await api('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ login: form.login.trim().toLowerCase(), password: form.password }),
        });
        done(data.user);
      }
    } catch (err) {
      if (isReset && err.code === 'RESET_LINK_INVALID') { setResetState('failed'); setError(err.message); }
      else if ((isForgot || isRequestVerification) && err.status === 429) resendError(err);
      else if (isRegister && err.fieldErrors && Object.keys(err.fieldErrors).length) {
        if (err.fieldErrors.username && err.status === 409) usernameConflict.current = form.username.trim().toLowerCase();
        setFieldErrors(prev => ({ ...prev, ...err.fieldErrors }));
      } else setError(err.message);
      // Correct password but email not verified yet -> offer to resend the link
      if (err.code === 'EMAIL_NOT_VERIFIED') setResendLogin(form.login.trim().toLowerCase());
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (busy || remaining) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const nextTracking = tracking || makeTracking();
      const data = await api('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ login: resendLogin || resendTarget.trim(), tracking: nextTracking }),
      });
      startCooldown();
      setTracking(nextTracking);
      setSuccess(data.message);
    } catch (err) {
      resendError(err);
    } finally {
      setBusy(false);
    }
  }

  async function resendReset() {
    if (busy || remaining) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      const nextTracking = tracking || makeTracking();
      await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: resetEmail, tracking: nextTracking }) });
      startCooldown(); setTracking(nextTracking); setSuccess('If that email is registered, a new reset link has been sent.');
    } catch (e) { resendError(e); } finally { setBusy(false); }
  }

  return (
    <div className="auth">
      <section className="auth-story">
        <button className="auth-back mono" onClick={home}>
          ← BACK TO HEATSAFE
        </button>

        <div>
          <span className="mono">YOUR CITY. YOUR COMMUNITY.</span>
          <h1>
            Better days.
            <br />
            <em>Together.</em>
          </h1>
          <p>
            A little awareness. A little care.
            <br />
            A cooler way to move through KL.
          </p>
        </div>

        <ClimateArt compact />

        <span className="mono auth-story-footer">KUALA LUMPUR / 3.1390° N, 101.6869° E</span>
      </section>

      <section className="auth-form">
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ThemeToggle />
        </div>

        <div className="auth-brand"></div>
        <div className="auth-brand">
          <span className="auth-brand-icon">
            <Sun size={22} />
          </span>

          <span>
            HEATSAFE <b>KL</b>
          </span>
        </div>

        {isReset && resetState !== 'valid' ? (
          <div className="email-verification" aria-live="polite">
            <div className={'verification-icon ' + resetState}>{resetState === 'loading' ? <LoaderCircle size={34}/> : <AlertCircle size={34}/>}</div>
            <div className="eyebrow">ACCOUNT RECOVERY</div>
            <h2>{resetState === 'loading' ? 'Checking your reset link…' : 'Password reset unsuccessful'}</h2>
            {error && <div className="notice" role="alert">{error}</div>}
            {resetState === 'failed' && <>
              <p className="verification-description">Request a new password reset link or return to sign in.</p>
              <button type="button" className="btn secondary wide" onClick={() => changeMode('forgot')}>Request new reset link</button>
              <button type="button" className="btn primary wide" onClick={() => changeMode('login')}>Back to sign in <ArrowUpRight size={16}/></button>
            </>}
          </div>
        ) : (isResetWaiting || isResetDone) ? (
          <div className="email-verification" aria-live="polite">
            <div className={'verification-icon ' + (isResetDone ? 'verified' : 'mail')}>{isResetDone ? <CheckCircle2 size={34}/> : <Mail size={34}/>}</div>
            <div className="eyebrow">ACCOUNT RECOVERY</div>
            <h2>{isResetDone ? 'Password reset successful' : 'Check your email'}</h2>
            <p className="verification-description">{isResetDone ? 'Your password has been reset. Return to your original HeatSafe KL tab to sign in, or continue here.' : 'If this email is registered, a password reset link has been sent.'}</p>
            {isResetWaiting && <><div className="verification-address">{resetEmail}</div><div className="verification-wait"><LoaderCircle size={18}/> Waiting for password reset…</div><p className="verification-description">Check your inbox and spam folder. The link is valid for 30 minutes.</p></>}
            {error && <div className="notice" role="alert">{error}</div>}
            {success && <div className="notice success" role="status">{success}</div>}
            {isResetWaiting && <button type="button" className="btn secondary wide" disabled={busy || remaining > 0} onClick={resendReset}>{busy ? 'Please wait…' : remaining ? `Resend reset link (${remaining}s)` : 'Resend reset link'}</button>}
            <button type="button" className="btn primary wide" disabled={busy} onClick={() => { if (isResetWaiting) setForm(prev => ({ ...prev, login: resetEmail })); changeMode('login'); }}>{isResetDone ? 'Continue to sign in' : 'Back to sign in'} <ArrowUpRight size={16}/></button>
          </div>
        ) : (isPending || isVerification) ? (
          <div className="email-verification" aria-live="polite">
            <div className={'verification-icon ' + (isPending ? 'mail' : verificationState === 'already' ? 'verified' : ['expired','invalid'].includes(verificationState) ? 'failed' : verificationState)}>
              {isPending ? <Mail size={34}/> : ['verified','already'].includes(verificationState) ? <CheckCircle2 size={34}/> : ['failed','expired','invalid'].includes(verificationState) ? <AlertCircle size={34}/> : <LoaderCircle size={34}/>}
            </div>
            <div className="eyebrow">ACCOUNT VERIFICATION</div>
            <h2>{isPending ? 'Check your email' : verificationState === 'verified' ? 'Email verified successfully!' : verificationState === 'already' ? 'Email already verified' : verificationState === 'expired' ? 'Verification link expired' : verificationState === 'invalid' ? 'Invalid verification link' : verificationState === 'failed' ? 'Verification unsuccessful' : 'Verifying your email…'}</h2>
            <p className="verification-description">{isPending ? 'If your account needs verification, a verification link has been sent.' : verificationState === 'verified' ? 'Your account is activated. Return to your original HeatSafe KL tab to sign in, or continue here.' : verificationState === 'already' ? 'Your email address has already been verified. You can sign in to your HeatSafe KL account.' : ['failed','expired','invalid'].includes(verificationState) ? 'Request a new verification link or return to sign in.' : 'Please wait while we confirm your email address.'}</p>
            {isPending && <div className="verification-address">{form.email}</div>}
            {error && <div className="notice" role="alert">{error}</div>}
            {success && <div className="notice success" role="status">{success}</div>}
            {isPending && <div className="verification-wait"><LoaderCircle size={18}/> Waiting for email verification…</div>}
            {isPending && <p className="verification-description">Check your inbox and spam folder. The link is valid for 30 minutes.</p>}
            {isVerification && ['failed','expired','invalid'].includes(verificationState) && <button type="button" className="btn secondary wide" onClick={() => { verificationRequest = undefined; changeMode('request-verification'); }}>Request new verification link</button>}
            {isPending && <button type="button" className="btn secondary wide" disabled={busy || remaining > 0 || !resendTarget.trim()} onClick={handleResend}>{busy ? 'Please wait…' : remaining ? `Resend verification email (${remaining}s)` : 'Resend verification email'}</button>}
            {(isPending || (verificationState !== 'loading')) && <button type="button" className="btn primary wide" onClick={() => { verificationRequest = undefined; changeMode('login'); }}>{['verified','already'].includes(verificationState) && !isPending ? 'Continue to sign in' : 'Back to sign in'} <ArrowUpRight size={16}/></button>}
          </div>
        ) : (<>
        <div className="eyebrow">SECURE COMMUNITY ACCESS</div>
        <h2>{copy.title}</h2>
        <p className="muted">{copy.sub}</p>

        {error && <div className="notice" role="alert">{error}</div>}
        {success && <div className="notice success" role="status">{success}</div>}

        {resendLogin && (
          <p className="switch" style={{ margin: '0 0 12px' }}>
            <button type="button" onClick={handleResend} disabled={busy || remaining > 0}>
              {remaining ? `Resend verification email (${remaining}s)` : 'Resend verification email'}
            </button>
          </p>
        )}

        <form onSubmit={handleSubmit} noValidate>
          {isRegister && (
            <>
              <Field label="Full name">
                <input
                  name="fullName"
                  aria-invalid={!!fieldErrors.fullName}
                  aria-describedby={fieldErrors.fullName ? "auth-error-fullName" : undefined}
                  value={form.fullName}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  disabled={busy}
                  placeholder="e.g. Sarah Ahmad"
                />
                {fieldErrors.fullName && (
                  <span className="field-error" id="auth-error-fullName" role="alert">{fieldErrors.fullName}</span>
                )}
              </Field>

              <Field label="Username">
                <input
                  name="username"
                  aria-invalid={!!fieldErrors.username}
                  aria-describedby={fieldErrors.username ? "auth-error-username" : undefined}
                  value={form.username}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  disabled={busy}
                  placeholder="e.g. sarah_kl"
                />
                {checkingUsername && <span className="auth-password-hint" role="status">Checking username…</span>}
                {fieldErrors.username && (
                  <span className="field-error" id="auth-error-username" role="alert">{fieldErrors.username}</span>
                )}
              </Field>
            </>
          )}

          {(isRegister || isForgot) && (
            <Field label="Email">
              <input
                type="email"
                name="email"
                  aria-invalid={!!fieldErrors.email}
                  aria-describedby={fieldErrors.email ? "auth-error-email" : undefined}
                value={form.email}
                onChange={handleChange}
                  onBlur={handleBlur}
                  disabled={busy}
                placeholder="you@example.com"
              />
              {isRegister && checkingEmail && <span className="auth-password-hint" role="status">Checking email…</span>}
              {fieldErrors.email && (
                <span className="field-error" id="auth-error-email" role="alert">{fieldErrors.email}</span>
              )}
            </Field>
          )}

          {(isLogin || isRequestVerification) && (
            <Field label="Email or username">
              <input
                name="login"
                  aria-invalid={!!fieldErrors.login}
                  aria-describedby={fieldErrors.login ? "auth-error-login" : undefined}
                value={form.login}
                onChange={handleChange}
                  onBlur={handleBlur}
                  disabled={busy}
              />
              {fieldErrors.login && (
                <span className="field-error" id="auth-error-login" role="alert">{fieldErrors.login}</span>
              )}
            </Field>
          )}

          {!isForgot && !isRequestVerification && (
            <Field label={isReset ? 'New password' : 'Password'}>
              <PasswordInput
                name="password"
                value={form.password}
                onChange={handleChange}
                  onBlur={handleBlur}
                  disabled={busy}
                error={fieldErrors.password}
              />
              {isRegister && !fieldErrors.password && <span className="auth-password-hint">At least 8 characters, including uppercase, lowercase and a number.</span>}
            </Field>
          )}

          {(isRegister || isReset) && (
            <Field label="Confirm password">
              <PasswordInput
                name="confirmPassword"
                value={form.confirmPassword}
                onChange={handleChange}
                  onBlur={handleBlur}
                  disabled={busy}
                error={fieldErrors.confirmPassword}
              />
            </Field>
          )}

          {isLogin && (
            <p className="switch" style={{ textAlign: 'right', margin: '0 0 12px' }}>
              <button type="button" onClick={() => changeMode('forgot')}>
                Forgot password?
              </button>
            </p>
          )}

          <button className="btn primary wide" disabled={busy || (isRegister && (checkingUsername || checkingEmail)) || ((isForgot || isRequestVerification) && remaining > 0)}>
            {busy ? 'Please wait…' : (isForgot || isRequestVerification) && remaining ? `${copy.button} (${remaining}s)` : copy.button} <ArrowUpRight size={16} />
          </button>
        </form>

        {(isForgot || isReset || isRequestVerification) ? (
          <p className="switch">
            <button type="button" onClick={() => changeMode('login')}>← Back to sign in</button>
          </p>
        ) : (
          <>
            <p className="switch">
              {isRegister ? 'Already registered?' : 'New to HeatSafe?'}{' '}
              <button type="button" onClick={() => changeMode(isRegister ? 'login' : 'register')}>
                {isRegister ? 'Sign in' : 'Create an account'}
              </button>
            </p>
            <p className="switch">
              <button type="button" onClick={guest}>Continue as public visitor</button>
            </p>
          </>
        )}

        </>)}
        <p className="fine">
          Heat Index is informational and is not a substitute for official emergency advice.
        </p>
      </section>
    </div>
  );
}

export default Auth;
