import {REPORT_LABELS,reportState,reportTone} from '../lib/reportStatus.js';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Upload, MapPin, FileText, Eye, DoorOpen, Coffee, HelpCircle, Wallet } from 'lucide-react';
import { api, asset, dt, status } from '../lib/api.js';

export const CENTRE_ACCESS = {
  no_purchase: { label: 'No purchase needed', Icon: DoorOpen, detail: 'Use the public indoor areas without buying food or products. Parking and optional services may have separate charges.' },
  purchase_required: { label: 'Purchase expected', Icon: Coffee, detail: 'Plan to buy a drink or food to use customer seating. Ask staff about seating availability and any minimum order.' },

};

export const centreAccessPolicy = centre => Object.hasOwn(CENTRE_ACCESS, centre?.access_policy) ? centre.access_policy : 'no_purchase';

export function CentreAccessBadge({ centre }) {
  const key = centreAccessPolicy(centre), { label, Icon } = CENTRE_ACCESS[key];
  return <span className={'centre-access-badge ' + key}><Icon size={13} aria-hidden="true" />{label}</span>;
}

export function CentreVisitInfo({ centre }) {
  const policy = CENTRE_ACCESS[centreAccessPolicy(centre)];
  return <aside className={'centre-visit-info ' + centreAccessPolicy(centre)} aria-label="Purchase and access information">
    <span className="centre-visit-icon"><Wallet size={21} aria-hidden="true" /></span>
    <div><small>BEFORE YOU VISIT</small><CentreAccessBadge centre={centre} />
      {centre.verified === true && centre.ai_passed === true &&
        <small className="centre-entry-confirmed">Details and photos checked</small>}
      <p>{centre.access_notes?.trim() || policy.detail}</p></div>
  </aside>;
}

export function CentreAccessFilters({ centres, value, onChange }) {
  const policies = ['no_purchase', 'purchase_required'];
  const counts = { no_purchase: 0, purchase_required: 0 };
  centres.forEach(centre => { const policy = centreAccessPolicy(centre); if (policies.includes(policy)) counts[policy]++; });
  return <section className="centre-access-filters" aria-label="Filter cooling centres by purchase policy">
    <div className="centre-access-intro"><span><Wallet size={18} aria-hidden="true" /></span><div><h3>A cooler place, within your budget.</h3><p>Select a category. Select it again to show all places.</p></div></div>
    <div className="centre-access-options" role="group" aria-label="Purchase preference">
      {policies.map(key => <button key={key} type="button" aria-pressed={value === key}
        className={'centre-access-option ' + key + (value === key ? ' selected' : '')} onClick={() => onChange(value === key ? 'all' : key)}>
        {CENTRE_ACCESS[key].label}<span>{counts[key]}</span>
      </button>)}
    </div>
  </section>;
}

export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Photo({ label = 'Photo', file, onChange }) {
  return (
    <label className="upload">
      <Upload size={18} />
      <span>
        <b>{label}</b>
        <small>JPG, PNG or WebP · max 5 MB</small>
        <small>{file?.name || 'Choose image'}</small>
      </span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={e => onChange(e.target.files?.[0] || null)}
      />
    </label>
  );
}

export function Metric({ icon: Icon, label, value, note, color }) {
  return (
    <div className="metric">
      <div className={'metricicon ' + color}>
        <Icon size={19} />
      </div>
      <div>
        <small>{label}</small>
        <b>{value}</b>
        <span>{note}</span>
      </div>
    </div>
  );
}

export function Panel({ title, sub, action, click, children }) {
  return (
    <section className="panel">
      <header className="panelhead">
        <div>
          <h3>{title}</h3>
          <p>{sub}</p>
        </div>
        {action && (
          <button className="textlink" onClick={click}>
            {action} ↗
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

export function Empty({ title, text }) {
  return (
    <div className="empty">
      <MapPin size={25} />
      <b>{title}</b>
      <p>{text}</p>
    </div>
  );
}

export function ReportTable({ rows, onSelect }) {
  return rows.length ? (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Report</th>
            <th>Submitted by</th>
            <th>Location</th>
            <th>Date</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id}>
              <td>
                <div className="reportname">
                  {r.image_url ? (
                    <img src={asset(r.image_url)} alt="Report evidence" />
                  ) : (
                    <FileText />
                  )}
                  <span>
                    <b>{r.title}</b>
                    <small>{r.category}</small>
                  </span>
                </div>
              </td>
              <td>{r.reporter_name || 'You'}</td>
              <td>{r.location_text}</td>
              <td>{dt(r.created_at)}</td>
              <td>
                <span className={'pill ' + reportTone(reportState(r))}>
                  {REPORT_LABELS[reportState(r)]}
                </span>
              </td>
              <td>
                <button
                  className="iconbtn"
                  onClick={() => onSelect(r)}
                  aria-label="View report"
                >
                  <Eye size={16} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty
      title="No reports found"
      text="Reports will appear after a registered user submits one."
    />
  );
}

export function ReportCard({ r }) {
  return (
    <article className="reportcard">
      <div className="reporttop">
        <span className={'pill ' + reportTone(reportState(r))}>{REPORT_LABELS[reportState(r)]}</span>
        <small>{dt(r.created_at)}</small>
      </div>

      <h3>{r.title}</h3>
      <span className="tag">{r.category}</span>
      <p>{r.description}</p>
      <p>⌖ {r.location_text}</p>

      {r.image_url && (
        <img
          className="reportimg"
          src={asset(r.image_url)}
          alt="Report evidence"
        />
      )}

      {r.review_note && (
        <div className="reviewnote">
          <b>Administrator note</b>
          <p>{r.review_note}</p>
        </div>
      )}

      {r.review_image_url && (
        <div className="evidence">
          <b>Review photo</b>
          <img src={asset(r.review_image_url)} alt="Review evidence" />
        </div>
      )}
    </article>
  );
}

export function PasswordPanel() {
  const [f, F] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [msg, M] = useState('');
  const [msgType, MT] = useState('');
  const [busy, B] = useState(false);

  function updateField(name, value) {
    F(previous => ({ ...previous, [name]: value }));
    M('');
    MT('');
  }

  async function submit(e) {
    e.preventDefault();
    M('');
    MT('');

    if (f.newPassword !== f.confirmPassword) {
      M('New password and confirm password do not match.');
      MT('error');
      return;
    }

    if (f.newPassword.length < 8) {
      M('New password must contain at least 8 characters.');
      MT('error');
      return;
    }

    B(true);
    try {
      const result = await api('/account/password', {
        method: 'PATCH',
        body: JSON.stringify({
          currentPassword: f.currentPassword,
          newPassword: f.newPassword,
        }),
      });

      M(result.message || 'Password updated successfully.');
      MT('success');
      F({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (e) {
      M(e.message || 'Unable to update password. Please check your current password and try again.');
      MT('error');
    } finally {
      B(false);
    }
  }

  return (
    <Panel title="Account security" sub="Update your password">
      <form className="stack" onSubmit={submit}>
        <Field label="Current password">
          <input
            type="password"
            autoComplete="current-password"
            required
            value={f.currentPassword}
            onChange={e => updateField('currentPassword', e.target.value)}
          />
        </Field>

        <Field label="New password (8+ characters)">
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={f.newPassword}
            onChange={e => updateField('newPassword', e.target.value)}
          />
        </Field>

        <Field label="Confirm new password">
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={f.confirmPassword}
            onChange={e => updateField('confirmPassword', e.target.value)}
            aria-invalid={Boolean(f.confirmPassword) && f.newPassword !== f.confirmPassword}
          />
        </Field>

        {msg && (
          <small
            role={msgType === 'error' ? 'alert' : 'status'}
            style={{
              display: 'block',
              color: msgType === 'error' ? '#b42318' : '#16803c',
              marginTop: '2px',
            }}
          >
            {msg}
          </small>
        )}

        <button className="btn secondary" type="submit" disabled={busy}>
          {busy ? 'Updating password…' : 'Update password'}
        </button>
      </form>
    </Panel>
  );
}

/* Accessible viewport dialog shared by website pages */
export function ViewportModal({ children, onClose, labelledBy, wide = false, className = '' }) {
  const dialog = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement;
    const root = document.getElementById('root');
    const previousInert = root?.inert;
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    window.scrollTo({ top: window.scrollY, left: window.scrollX, behavior: 'instant' });
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${parseFloat(getComputedStyle(body).paddingRight) + scrollbarWidth}px`;
    }
    dialog.current.scrollTop = 0;
    dialog.current.focus({ preventScroll: true });
    if (root) root.inert = true;

    function handleKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
      }
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.current.querySelectorAll(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
      )].filter(element => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first) {
        event.preventDefault();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      if (root) root.inert = previousInert;
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      className="overlay premium-shell admin-shell viewport-overlay"
      onClick={event => { if (event.target === event.currentTarget) close.current(); }}
    >
      <div
        ref={dialog}
        className={`modal viewport-modal${wide ? ' wide' : ''}${className ? ' '+className : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
