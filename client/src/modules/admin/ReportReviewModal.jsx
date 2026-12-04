import React, {useEffect, useRef, useState} from 'react';
import {X, CheckCircle2, XCircle, Languages, MapPin, CalendarDays, UserRound, ChevronLeft, ChevronRight, ShieldCheck, FileText, Info} from 'lucide-react';
import {api} from '../../lib/api.js';
import {REPORT_LABELS,reportState,reportTone} from '../../lib/reportStatus.js';
import {ViewportModal} from '../../components/Shared.jsx';

const relevance={relevant:'Relevant',partially_relevant:'Partially relevant',unrelated:'Not relevant'};
export default function ReportReviewModal({selected,isAdmin,setSelected,refresh,setError,setSuccess,asset,dt}) {
  const [note,setNote]=useState(''),[saving,setSaving]=useState(false),[error,setLocalError]=useState('');
  const [photo,setPhoto]=useState(0),[language,setLanguage]=useState('en'),[translation,setTranslation]=useState(null),[translating,setTranslating]=useState(false);
  const request=useRef(null);
  useEffect(()=>{setNote('');setLocalError('');setPhoto(0);setTranslation(null);setTranslating(false);return()=>request.current?.abort();},[selected?.id]);
  if(!selected)return null;
  const state=reportState(selected),canReview=isAdmin&&state==='under_review';
  const photos=[...new Set((selected.images?.length?selected.images:[selected.image_url]).filter(Boolean))];
  const index=Math.min(photo,Math.max(0,photos.length-1));
  const close=()=>{if(!saving)setSelected(null);};
  async function translate(){
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setTranslating(true);setLocalError('');setTranslation(null);
    try{const result=await api(`/admin/reports/${selected.id}/translate`,{method:'POST',body:JSON.stringify({language:'auto',targetLanguage:language}),signal:controller.signal});if(!controller.signal.aborted)setTranslation(result);}
    catch(e){if(!controller.signal.aborted)setLocalError(e.message);}
    finally{if(!controller.signal.aborted)setTranslating(false);}
  }
  async function decide(event){
    event.preventDefault();if(saving||!canReview)return;
    const action=event.nativeEvent.submitter?.value;
    if(!['approve','reject'].includes(action))return;
    if(action==='reject'&&!note.trim()){setLocalError('Please explain why this report is being rejected.');return;}
    setSaving(true);setLocalError('');setError('');
    try{const saved=await api(`/admin/reports/${selected.id}/review`,{method:'POST',body:JSON.stringify({action,note})});
      setSuccess((action==='approve'?'Report approved and published.':'Report rejected.')+(saved.account_deactivated?' The account reached 20 rejected or removed reports and was automatically deactivated.':''));
      setSelected(null);await refresh();
    }catch(e){setLocalError(e.message);}finally{setSaving(false);}
  }
  return <ViewportModal wide className="report-review-dialog" onClose={close} labelledBy="report-review-dialog-title">
    <header className="rrd-header"><div><span className="rrd-kicker"><FileText size={15}/> COMMUNITY REPORT · #{selected.id}</span><h2 id="report-review-dialog-title">{selected.category||'Report details'}</h2><span className={'pill '+reportTone(state)}>{REPORT_LABELS[state]}</span></div><button type="button" className="rrd-close" disabled={saving} aria-label="Close report details" onClick={close}><X size={23}/></button></header>
    <div className="rrd-body">
      <div className="rrd-meta"><span><CalendarDays size={16}/>{dt(selected.created_at)}</span><span><MapPin size={16}/>{selected.area||'Kuala Lumpur'}</span></div>
      {state==='removed'&&<div className="rrd-removed"><Info size={21}/><div><strong>Removed from Community</strong><p>{selected.removal_reason==='community_flags'?'Automatically removed after five or more user flags.':'This report has been removed from the community.'} It remains in the author’s My Reports.</p></div></div>}
      <div className="rrd-columns">
        <section className="rrd-photo-panel" aria-label="Submitted photos"><h3>Submitted photos <span>{photos.length}</span></h3>
          {photos.length?<><div className="rrd-photo"><img src={asset(photos[index])} alt={`Submitted photo ${index+1} of ${photos.length}`}/></div>{photos.length>1&&<div className="rrd-gallery-controls"><button type="button" aria-label="Previous photo" disabled={index===0} onClick={()=>setPhoto(index-1)}><ChevronLeft size={19}/></button><span>{index+1} / {photos.length}</span><button type="button" aria-label="Next photo" disabled={index===photos.length-1} onClick={()=>setPhoto(index+1)}><ChevronRight size={19}/></button></div>}</>:<div className="rrd-no-photo"><FileText size={35}/><p>No photo attached</p></div>}
          <div className="rrd-ai"><ShieldCheck size={19}/><div><span>AI photo relevance</span><strong>{relevance[selected.ai_relevance]||'Not assessed'}</strong></div></div>
        </section>
        <div className="rrd-information">
          <section className="rrd-description"><h3>What was reported</h3><p>{selected.description}</p><div className="rrd-location"><MapPin size={18}/><div><small>Incident location</small><p>{selected.location_text}</p></div></div>
            {isAdmin&&<details className="rrd-translate"><summary><Languages size={16}/>Translate description</summary><div><select aria-label="Translation language" value={language} disabled={translating} onChange={e=>{setLanguage(e.target.value);setTranslation(null);}}><option value="en">English</option><option value="ms">Bahasa Melayu</option><option value="zh-CN">Mandarin</option></select><button type="button" className="btn secondary small" disabled={translating} onClick={translate}>{translating?'Translating…':'Translate'}</button></div>{translation&&<p>{translation.sameLanguage?'The description is already in this language.':translation.translatedText}</p>}</details>}
          </section>
          {isAdmin&&<section className="rrd-reporter"><h3>Reporter account</h3><div className="rrd-person"><span>{selected.reporter_avatar?<img src={asset(selected.reporter_avatar)} alt="Reporter profile"/>:<UserRound size={24}/>}</span><div><strong>{selected.community_username||'Community username not assigned'}</strong><p>{selected.reporter_name||'Name not available'}</p></div></div><dl><div><dt>Account username</dt><dd>@{selected.reporter_username||'—'}</dd></div><div><dt>Email</dt><dd>{selected.reporter_email||'—'}</dd></div></dl></section>}
        </div>
      </div>
      {canReview&&<form id="report-review-decision" className="rrd-decision" onSubmit={decide}><div><h3>Review decision</h3><p>Approve to publish this review request, or reject with a clear reason for the author.</p></div><label htmlFor="report-decision-note">Decision note <span>Required when rejecting</span></label><textarea id="report-decision-note" rows={3} maxLength={2000} value={note} disabled={saving} onChange={e=>setNote(e.target.value)} placeholder="Explain your decision…"/></form>}
      {state!=='removed'&&selected.review_note&&<section className="rrd-saved-note"><h3>Decision note</h3><p>{selected.review_note}</p></section>}
      {error&&<p className="rrd-error" role="alert">{error}</p>}
    </div>
    <footer className="rrd-footer"><span>{canReview?'Administrator decision required':'Report record · View only'}</span><div><button type="button" className="btn secondary" disabled={saving} onClick={close}>Close</button>{canReview&&<><button type="submit" form="report-review-decision" value="reject" className="btn danger-outline" disabled={saving}><XCircle size={17}/>Reject</button><button type="submit" form="report-review-decision" value="approve" className="btn primary" disabled={saving}><CheckCircle2 size={17}/>{saving?'Saving…':'Approve'}</button></>}</div></footer>
  </ViewportModal>;
}
