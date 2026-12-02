import React, { useState, useEffect } from 'react';
import { api } from '../../lib/api.js';
import {REPORT_LABELS,reportState,reportTone} from '../../lib/reportStatus.js';
import {
  X,
  CheckCircle2,
  XCircle,
  Languages,
  ArrowRight,
  Copy,
  EyeOff,
  Info
} from 'lucide-react';
import { ViewportModal } from '../../components/Shared.jsx';

const LANGUAGE_NAMES = {
  en: 'English',
  ms: 'Bahasa Melayu',
  'zh-CN': 'Mandarin',
};

export default function ReportReviewModal({
  selected,
  isAdmin,
  setSelected,
  refresh,
  setError,
  setSuccess,
  asset,
  dt,
  Field,
  Photo
}) {
  const [rv, setRv] = useState({
    status: 'approved',
    note: ''
  });

  const [reviewPhoto, setReviewPhoto] = useState(null);
  const [saving,setSaving]=useState(false);

  const [language, setLanguage] = useState('auto');
  const [targetLanguage, setTargetLanguage] = useState('en');
  const [translation, setTranslation] = useState(null);
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState('');

  const reportId = selected?.id;
  const requestRef = React.useRef(null);

  useEffect(() => {
    setRv({status:'approved',note:''});
    setReviewPhoto(null);
    setLanguage('auto');
    setTargetLanguage('en');
    setTranslation(null);
    setTranslationError('');
    setTranslating(false);

    return () => requestRef.current?.abort();
  }, [reportId]);

  async function translateReport() {
    if (!reportId || translating) return;

    const controller = new AbortController();
    requestRef.current = controller;

    setTranslating(true);
    setTranslationError('');
    setTranslation(null);

    try {
      const result = await api(
        `/admin/reports/${reportId}/translate`,
        {
          method: 'POST',
          body: JSON.stringify({
            language,
            targetLanguage,
          }),
          signal: controller.signal,
        }
      );

      if (!controller.signal.aborted) {
        setTranslation(result);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setTranslationError(error.message);
      }
    } finally {
      if (!controller.signal.aborted) {
        setTranslating(false);
      }
    }
  }

  async function reviewReport(event) {
    event.preventDefault();

    if (!selected) return;

    const action=event.nativeEvent.submitter?.value||'approve';
    if(action==='remove'&&!window.confirm('Remove this report permanently from Community? It will remain in the author’s My Reports as Removed.'))return;
    if(action==='reject'&&!rv.note.trim()){setError('Enter a reason before rejecting this report.');return;}
    setSaving(true);
    const formData = new FormData();

    formData.append('action', action);
    formData.append('note', rv.note);

    if (reviewPhoto) {
      formData.append('reviewImage', reviewPhoto);
    }

    try {
      await api(
        `/admin/reports/${selected.id}/review`,
        {
          method: 'POST',
          body: formData,
        }
      );

      setSuccess({approve:'Report approved and published.',reject:'Report rejected.',republish:'Report republished. Earlier flags were resolved.',remove:'Report removed from Community.'}[action]);
      setSelected(null);
      setReviewPhoto(null);
      setRv({ status: 'approved', note: '' });

      await refresh();
    } catch (error) {
      setError(error.message);
    } finally {setSaving(false);}
  }

  if (!selected) return null;

  return (
    <ViewportModal
      onClose={() => setSelected(null)}
      labelledBy="report-review-dialog-title"
    >
      <div className="modalhead">
        <div>
          <small>REPORT REVIEW · #{selected.id}</small>
          <h2 id="report-review-dialog-title">
            {selected.title}
          </h2>
        </div>

        <button
          className="iconbtn"
          aria-label="Close report review"
          onClick={() => setSelected(null)}
        >
          <X />
        </button>
      </div>

      <div className="metarow">
        <span>{selected.reporter_name || 'Your report'}</span>
        <span>⌖ {selected.location_text}</span>
        <span>{dt(selected.created_at)}</span>
      </div>

      {isAdmin&&<section className="review-account-identity"><h3>Reporter identity</h3><div><span><small>Full name</small><b>{selected.reporter_name||'—'}</b></span><span><small>Account username</small><b>@{selected.reporter_username||'—'}</b></span><span><small>Email</small><b>{selected.reporter_email||'—'}</b></span><span><small>Community username</small><b>{selected.community_username||'Not assigned'}</b></span></div></section>}
      <span className="tag">{selected.category}</span>

      {/* Report description and translation */}
      <section className="report-translation">

        <div className="report-translation-header">
          <b>Description</b>
        </div>

        <p className="report-original-text">
          {selected.description}
        </p>

        {isAdmin && (
          <div className="report-translation-controls">

            <div className="translation-heading">
              <Languages size={16} />
              <span>Translate description</span>
            </div>

            <div className="translation-language-row">

              <div className="translation-language-field">
                <label htmlFor="translation-source">
                  From
                </label>

                <select
                  id="translation-source"
                  value={language}
                  disabled={translating}
                  onChange={event => {
                    setLanguage(event.target.value);
                    setTranslation(null);
                    setTranslationError('');
                  }}
                >
                  <option value="auto">Auto-detect</option>
                  <option value="en">English</option>
                  <option value="ms">Bahasa Melayu</option>
                  <option value="zh-CN">Mandarin</option>
                </select>
              </div>

              <ArrowRight
                size={20}
                className="translation-direction-icon"
                aria-hidden="true"
              />

              <div className="translation-language-field">
                <label htmlFor="translation-target">
                  To
                </label>

                <select
                  id="translation-target"
                  value={targetLanguage}
                  disabled={translating}
                  onChange={event => {
                    setTargetLanguage(event.target.value);
                    setTranslation(null);
                    setTranslationError('');
                  }}
                >
                  <option value="en">English</option>
                  <option value="ms">Bahasa Melayu</option>
                  <option value="zh-CN">Mandarin</option>
                </select>
              </div>

            </div>

            <div className="translation-button-row">
              <button type="button" className="translation-action"
                disabled={translating}
                onClick={() => translation ? setTranslation(null) : translateReport()}>
                {translation ? <EyeOff size={15} /> : <Languages size={15} />}
                {translating ? 'Translating…' : translation ? 'Hide translation' : 'Translate'}
              </button>
            </div>

            <div aria-live="polite">
              {translationError && <p className="report-translation-error">{translationError}</p>}
              {translation && (
                <div className="report-translated-text">
                  <div className="translation-result-header">
                    <div className="translation-result-title">
                      <b>{translation.sameLanguage ? 'No translation needed' : 'Translated description'}</b>
                      <div className="translation-language-badge">
                        {LANGUAGE_NAMES[translation.detectedLanguage] || translation.detectedLanguage}
                        <ArrowRight size={13} aria-hidden="true" />
                        {LANGUAGE_NAMES[translation.targetLanguage] || LANGUAGE_NAMES[targetLanguage]}
                      </div>
                    </div>
                    {!translation.sameLanguage && (
                      <button type="button" className="translation-copy-btn"
                        title="Copy translation" aria-label="Copy translation"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(translation.translatedText);
                            setSuccess('Translation copied.');
                          } catch {
                            setTranslationError('Unable to copy translation.');
                          }
                        }}>
                        <Copy size={17} />
                      </button>
                    )}
                  </div>
                  <div className="translation-result-body">
                    <p>{translation.sameLanguage ? 'The description is already in the selected language.' : translation.translatedText}</p>
                  </div>
                  {!translation.sameLanguage && (
                    <div className="translation-disclaimer">
                      <Info size={13} aria-hidden="true" />
                      <span>Machine translated by MyMemory. Verify important details.</span>
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>
        )}

      </section>

      {/* Submitted evidence */}
      {selected.image_url && (
        <div className="evidence">
          <b>Submitted evidence</b>
          <img
            src={asset(selected.image_url)}
            alt="Submitted evidence"
          />
        </div>
      )}

      {/* Existing review note */}
      {selected.review_note && (
        <div className="reviewnote">
          <b>Review note</b>
          <p>{selected.review_note}</p>
        </div>
      )}

      {/* Administrator evidence */}
      {selected.review_image_url && (
        <div className="evidence">
          <b>Administrator review photo</b>
          <img
            src={asset(selected.review_image_url)}
            alt="Administrator review evidence"
          />
        </div>
      )}

      <div className="report-current-state"><span className={'pill '+reportTone(reportState(selected))}>{REPORT_LABELS[reportState(selected)]}</span><span>AI photo check: <b>{{relevant:'Relevant',partially_relevant:'Partially relevant',unrelated:'Not relevant'}[selected.ai_relevance]||'Not assessed'}</b></span></div>
      {isAdmin&&['under_review','temporarily_hidden'].includes(reportState(selected))&&<form className="stack report-decision" onSubmit={reviewReport}>
        {reportState(selected)==='under_review'?<p>This user requested administrator review after an AI photo check. Approval publishes the report and records the administrator decision.</p>:<><p>This report was temporarily hidden after {selected.flag_count||5} active flags. Review the evidence before republishing or removing it.</p>{selected.flags?.length>0&&<ul className="report-flags">{selected.flags.map((f,i)=><li key={i}><b>{String(f.reason).replaceAll('_',' ')}</b>{f.details&&<p>{f.details}</p>}</li>)}</ul>}</>}
        <Field label={reportState(selected)==='under_review'?'Review note (required when rejecting)':'Moderation note (optional)'}><textarea rows={3} value={rv.note} onChange={e=>setRv(p=>({...p,note:e.target.value}))} maxLength={2000}/></Field>
        {reportState(selected)==='under_review'&&<Photo label="Review evidence photo (optional)" file={reviewPhoto} onChange={setReviewPhoto}/>}
        <div className="actions">{reportState(selected)==='under_review'?<><button type="submit" value="approve" className="btn primary" disabled={saving}><CheckCircle2 size={17}/>Approve</button><button type="submit" value="reject" className="btn danger-outline" disabled={saving}><XCircle size={17}/>Reject</button></>:<><button type="submit" value="republish" className="btn primary" disabled={saving}><CheckCircle2 size={17}/>Republish</button><button type="submit" value="remove" className="btn danger-outline" disabled={saving}><XCircle size={17}/>Remove</button></>}</div>
      </form>}

    </ViewportModal>
  );
}
