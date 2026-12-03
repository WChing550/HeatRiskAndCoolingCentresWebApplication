import React, { useState, useEffect } from 'react';
import { Sun, ArrowUpRight, Eye, EyeOff, Mail, CheckCircle2, AlertCircle, LoaderCircle } from 'lucide-react';
import { api } from '../../lib/api.js';
import ClimateArt from '../../components/ClimateArt.jsx';
import { Field } from '../../components/Shared.jsx';
import ThemeToggle from '../../components/ThemeToggle.jsx';
import './verification.css';

// Share the in-flight request across StrictMode effect replays.
let verificationRequest;
const VERIFY_CHANNEL = 'heatsafe-email-verification-v1';
function openVerificationChannel() {
  try { return new BroadcastChannel(VERIFY_CHANNEL); } catch { return null; }
}

const COPY = {
  login: { title: 'Welcome back', sub: 'Sign in to access heat insights and your reports.', button: 'Sign in' },
  register: { title: 'Create your account', sub: 'Join the community and help keep KL safer.', button: 'Create account' },
  forgot: { title: 'Forgot your password?', sub: "Enter your email and we'll send you a link to reset it.", button: 'Send reset link' },
  reset: { title: 'Set a new password', sub: 'Choose a new password for your account.', button: 'Update password' },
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
        <input {...inputProps} type={visible ? 'text' : 'password'} />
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
      {error && <span className="field-error">{error}</span>}
    </>
  );
}

function Auth({ home, mode, setMode, done, guest }) {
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
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  // When set, a "Resend verification email" button is shown (value = email or username to resend to)
  const [resendLogin, setResendLogin] = useState('');
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.search).get('token') || ''
  );

  const [verificationState, setVerificationState] = useState('loading');
  const [resendTarget, setResendTarget] = useState('');
  const [originalTabReady, setOriginalTabReady] = useState(false);
  const isVerification = mode === 'verify';
  const isPending = mode === 'check-email';
  const isRegister = mode === 'register';
  const isLogin = mode === 'login';
  const isForgot = mode === 'forgot';
  const isReset = mode === 'reset';
  const copy = COPY[mode] || COPY.login;

  useEffect(() => {
    if (resetToken) setMode('reset');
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
    let channel;
    let retry;
    let timeout;
    verificationRequest.then(data => {
      if (!active) return;
      setVerificationState('verified');
      const email = String(data.email || '').trim().toLowerCase();
      if (!email) return;
      setForm(prev => ({ ...prev, login: email }));
      channel = openVerificationChannel();
      if (!channel) return;
      const requestId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random();
      channel.onmessage = ({ data: message }) => {
        if (message?.type === 'ack' && message.requestId === requestId) {
          setOriginalTabReady(true);
          clearInterval(retry);
          clearTimeout(timeout);
        }
      };
      const notify = () => channel.postMessage({ type: 'verified', email, requestId });
      notify();
      retry = setInterval(notify, 700);
      timeout = setTimeout(() => clearInterval(retry), 10000);
    }).catch(err => {
      if (active) { setVerificationState('failed'); setError(err.message); }
    });
    return () => { active = false; clearInterval(retry); clearTimeout(timeout); channel?.close(); };
  }, [isVerification]);

  // Only the waiting tab for this exact account responds.
  useEffect(() => {
    if (!isPending || !resendTarget) return;
    const channel = openVerificationChannel();
    if (!channel) return;
    channel.onmessage = ({ data: message }) => {
      if (message?.type !== 'verified' || message.email !== resendTarget.toLowerCase()) return;
      channel.postMessage({ type: 'ack', requestId: message.requestId });
      setForm(prev => ({ ...prev, login: resendTarget, password: '', confirmPassword: '' }));
      setError('');
      setFieldErrors({});
      setResendLogin('');
      setSuccess('Email verified successfully. You can now sign in.');
      setMode('login');
    };
    return () => channel.close();
  }, [isPending, resendTarget, setMode]);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm({ ...form, [name]: value });
    // Clear error for field when user edits it
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
  }

  function changeMode(next) {
    setMode(next);
    setError('');
    setSuccess('');
    setFieldErrors({});
    setResendLogin('');
  }

  // Perform per-field validation
  function validateForm() {
    const errors = {};

    if (isRegister) {
      if (!form.fullName.trim()) {
        errors.fullName = 'Please enter your full name.';
      } else if (!/^(?=.*\p{L})[\p{L}\p{M} /]{2,60}$/u.test(form.fullName.trim())) {
        errors.fullName = 'Use 2–60 characters: letters, spaces and slash (/) only.';
      }

      if (!form.username.trim()) {
        errors.username = 'Please enter a username.';
      } else if (!USERNAME_REGEX.test(form.username.trim())) {
        errors.username = 'Username must be 3–20 characters and contain only letters, numbers or underscores.';
      }

      if (!form.email.trim()) {
        errors.email = 'Please enter your email.';
      } else if (!EMAIL_REGEX.test(form.email.trim())) {
        errors.email = 'Please enter a valid email address.';
      }

      if (!form.password) {
        errors.password = 'Please enter a password.';
      } else if (!PASSWORD_REGEX.test(form.password)) {
        errors.password = 'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, and one number.';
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
        errors.password = 'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, and one number.';
      }

      if (!form.confirmPassword) {
        errors.confirmPassword = 'Please confirm your password.';
      } else if (form.password !== form.confirmPassword) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }

    if (isForgot) {
      if (!form.email.trim()) errors.email = 'Please enter your email.';
      else if (!EMAIL_REGEX.test(form.email.trim())) errors.email = 'Please enter a valid email address.';
    }

    if (isLogin) {
      if (!form.login.trim()) errors.login = 'Please enter your email or username.';
      if (!form.password) errors.password = 'Please enter your password.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSuccess('');
    setResendLogin('');

    if (!validateForm()) return;

    setBusy(true);

    try {
      if (isRegister) {
        const payload = {
          fullName: form.fullName.trim(),
          email: form.email.trim().toLowerCase(),
          username: form.username.trim(),
          password: form.password,
        };

        const data = await api('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
        setMode('check-email');
        setResendTarget(payload.email);
        setForm((prev) => ({ ...prev, login: payload.email, password: '', confirmPassword: '' }));
        // The server tells us whether the verification email went out
        if (data.emailSent === false) setError('Account created, but the email could not be sent. Please request a new link below.');
      } else if (isForgot) {
        const data = await api('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: form.email.trim().toLowerCase() }),
        });
        setSuccess(data.message || 'If that email is registered, a reset link has been sent. Please check your inbox.');
      } else if (isReset) {
        await api('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, password: form.password }),
        });
        window.history.replaceState({}, '', window.location.pathname);
        setResetToken('');
        setForm((prev) => ({ ...prev, password: '', confirmPassword: '' }));
        setMode('login');
        setSuccess('Password updated. Please sign in with your new password.');
      } else {
        const data = await api('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ login: form.login.trim().toLowerCase(), password: form.password }),
        });
        done(data.user);
      }
    } catch (err) {
      setError(err.message);
      // Correct password but email not verified yet -> offer to resend the link
      if (err.code === 'EMAIL_NOT_VERIFIED') setResendLogin(form.login.trim().toLowerCase());
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const data = await api('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ login: resendLogin || resendTarget.trim() }),
      });
      setSuccess(data.message);
      setResendLogin('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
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

        {(isPending || isVerification) ? (
          <div className="email-verification" aria-live="polite">
            <div className={'verification-icon ' + (isPending ? 'mail' : verificationState)}>
              {isPending ? <Mail size={34}/> : verificationState === 'verified' ? <CheckCircle2 size={34}/> : verificationState === 'failed' ? <AlertCircle size={34}/> : <LoaderCircle size={34}/>}
            </div>
            <div className="eyebrow">ACCOUNT VERIFICATION</div>
            <h2>{isPending ? 'Check your email' : verificationState === 'verified' ? 'Email verified successfully!' : verificationState === 'failed' ? 'Verification unsuccessful' : 'Verifying your email…'}</h2>
            <p className="verification-description">{isPending ? 'Verify your email address to activate your account.' : verificationState === 'verified' ? (originalTabReady ? 'Your original HeatSafe KL tab is ready. Close this tab and return there to sign in.' : 'Your account is activated. Return to your original HeatSafe KL tab, or continue here if it is no longer open.') : verificationState === 'failed' ? 'You can request a new verification link below or sign in if you have already verified your email.' : 'Please wait while we confirm your email address.'}</p>
            {isPending && <div className="verification-address">{form.email}</div>}
            {error && <div className="notice" role="alert">{error}</div>}
            {success && <div className="notice success" role="status">{success}</div>}
            {isPending && <div className="verification-wait"><LoaderCircle size={18}/> Waiting for email verification…</div>}
            {isPending && <p className="verification-description">Check your inbox and spam folder. The link is valid for 24 hours.</p>}
            {isVerification && verificationState === 'failed' && <Field label="Email or username"><input value={resendTarget} onChange={e => setResendTarget(e.target.value)} autoComplete="username" /></Field>}
            {(isPending || verificationState === 'failed') && <button type="button" className="btn secondary wide" disabled={busy || !resendTarget.trim()} onClick={handleResend}>{busy ? 'Please wait…' : 'Resend verification email'}</button>}
            {(isPending || (verificationState !== 'loading' && !originalTabReady)) && <button type="button" className="btn primary wide" onClick={() => { verificationRequest = undefined; changeMode('login'); }}>{verificationState === 'verified' && !isPending ? 'Continue to sign in' : 'Back to sign in'} <ArrowUpRight size={16}/></button>}
          </div>
        ) : (<>
        <div className="eyebrow">SECURE COMMUNITY ACCESS</div>
        <h2>{copy.title}</h2>
        <p className="muted">{copy.sub}</p>

        {error && <div className="notice" role="alert">{error}</div>}
        {success && <div className="notice success" role="status">{success}</div>}

        {resendLogin && (
          <p className="switch" style={{ margin: '0 0 12px' }}>
            <button type="button" onClick={handleResend} disabled={busy}>
              Resend verification email
            </button>
          </p>
        )}

        <form onSubmit={handleSubmit} noValidate>
          {isRegister && (
            <>
              <Field label="Full name">
                <input
                  name="fullName"
                  value={form.fullName}
                  onChange={handleChange}
                  placeholder="e.g. Sarah Ahmad"
                />
                {fieldErrors.fullName && (
                  <span className="field-error">{fieldErrors.fullName}</span>
                )}
              </Field>

              <Field label="Username">
                <input
                  name="username"
                  value={form.username}
                  onChange={handleChange}
                  placeholder="e.g. sarah_kl"
                />
                {fieldErrors.username && (
                  <span className="field-error">{fieldErrors.username}</span>
                )}
              </Field>
            </>
          )}

          {(isRegister || isForgot) && (
            <Field label="Email">
              <input
                type="email"
                name="email"
                value={form.email}
                onChange={handleChange}
                placeholder="you@example.com"
              />
              {fieldErrors.email && (
                <span className="field-error">{fieldErrors.email}</span>
              )}
            </Field>
          )}

          {isLogin && (
            <Field label="Email or username">
              <input
                name="login"
                value={form.login}
                onChange={handleChange}
              />
              {fieldErrors.login && (
                <span className="field-error">{fieldErrors.login}</span>
              )}
            </Field>
          )}

          {!isForgot && (
            <Field label={isReset ? 'New password' : 'Password'}>
              <PasswordInput
                name="password"
                value={form.password}
                onChange={handleChange}
                error={fieldErrors.password}
              />
            </Field>
          )}

          {(isRegister || isReset) && (
            <Field label="Confirm password">
              <PasswordInput
                name="confirmPassword"
                value={form.confirmPassword}
                onChange={handleChange}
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

          <button className="btn primary wide" disabled={busy}>
            {busy ? 'Please wait…' : copy.button} <ArrowUpRight size={16} />
          </button>
        </form>

        {(isForgot || isReset) ? (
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
