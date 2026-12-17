import '../../community.css';
import React, { useEffect, useRef, useState } from 'react';
import { Users, Search, MapPin, RefreshCw, ChevronLeft, ChevronRight, ImageOff, CheckCircle2, Flag, X, ShieldAlert, MapPinOff, Clock, AlertCircle, ShieldCheck, Sun, Snowflake, ClipboardList, FilterX, Languages, Undo2 } from 'lucide-react';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { ViewportModal } from '../../components/Shared.jsx';
import { api, asset, dt } from '../../lib/api.js';

const AREAS = ['Bangsar','Brickfields','Bukit Bintang','Bukit Jalil','Cheras','Chow Kit','Damansara','Desa ParkCity','Jinjang','Kepong','Kuala Lumpur City Centre','Kuchai Lama','Mont Kiara','Pudu','Segambut','Sentul','Seputeh','Setapak','Setiawangsa','Sri Hartamas','Sri Petaling','Taman Tun Dr Ismail','Titiwangsa','Wangsa Maju','Other areas'];
const CATEGORIES = ['Unsafe heat conditions', 'Cooling centre issue'];
const RELEVANCE = { relevant: 'Relevant', partially_relevant: 'Partially relevant', category_mismatch: 'Category mismatch', unrelated: 'Unrelated' };
const PAGE_SIZE = 9;
const TRANSLATION_LANGUAGES = [['en', 'English'], ['ms', 'Bahasa Melayu'], ['zh-CN', '中文 (Chinese)']];

function ReportPhoto({ images, assessments, showAssessment = false }) {
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const photos = Array.isArray(images) ? images.filter(Boolean) : [];
  const current = Math.min(index, Math.max(0, photos.length - 1));
  function move(delta) {
    setFailed(false);
    setIndex((current + delta + photos.length) % photos.length);
  }
  const assessment = Array.isArray(assessments) ? assessments.find(item => item.image_url === photos[current]) : null;
  const relevance = assessment?.relevance === "partially_relevant" && assessment?.reason === "category_mismatch" ? "category_mismatch" : assessment?.relevance || "unknown";
  const photo = <div className="cf-photo">
    {photos.length && !failed ? <img src={asset(photos[current])} alt={`Report evidence ${current + 1}`} loading="lazy" onError={() => setFailed(true)} /> : <div className="cf-no-photo"><ImageOff size={24}/>Photo unavailable</div>}
    {photos.length > 1 && <><button type="button" className="cf-prev" aria-label="Previous photo" onClick={() => move(-1)}><ChevronLeft size={20}/></button><button type="button" className="cf-next" aria-label="Next photo" onClick={() => move(1)}><ChevronRight size={20}/></button><span className="cf-photo-count">{current + 1} / {photos.length}</span></>}
  </div>;
  if (!showAssessment) return photo;
  return <div className="cf-detail-gallery">{photo}{photos.length > 0 && <div className={`cf-photo-assessment cf-photo-assessment-${Object.hasOwn(RELEVANCE, relevance) ? relevance : "unknown"}`} aria-live="polite"><ShieldCheck size={15}/><span>Photo {current + 1} · <strong>{RELEVANCE[relevance] || "Not assessed"}</strong></span></div>}</div>;
}

const FLAG_REASONS = [['false_information','False or misleading information',ShieldAlert],['incorrect_location','Incorrect incident location',MapPinOff],['outdated_information','Outdated information',Clock],['misleading_photo','Misleading or unrelated photo',ImageOff],['spam_inappropriate','Spam or inappropriate content',AlertCircle]];
function FeedCard({ report, onConfirmation, onFlag }) {
  const [detailOpen,setDetailOpen] = useState(false);
  const [flagOpen,setFlagOpen] = useState(false);
  const [reason,setReason] = useState('');
  const [details,setDetails] = useState('');
  const [flagBusy,setFlagBusy] = useState(false);
  const [flagError,setFlagError] = useState('');
  // Card and details use the same translation state. Original text stays intact.
  const [targetLanguage, setTargetLanguage] = useState('');
  const [sourceLanguage, setSourceLanguage] = useState('auto');
  const [translations, setTranslations] = useState({});
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const [sourceOptionsOpen, setSourceOptionsOpen] = useState(false);
  const translationKey = (target, source) => JSON.stringify([report.description, target, source]);
  const currentTranslation = targetLanguage ? translations[translationKey(targetLanguage, sourceLanguage)] : null;
  async function selectTranslation(target, source = sourceLanguage) {
    setTargetLanguage(target);
    setSourceLanguage(source);
    setTranslationError('');
    if (!target || translations[translationKey(target, source)]) return;
    setTranslationBusy(true);
    try {
      const result = await api(`/reports/${report.id}/translate`, {
        method: 'POST',
        body: JSON.stringify({ language: source, targetLanguage: target })
      });
      if (typeof result.translatedText !== 'string') throw new Error('Translation unavailable. Please try again.');
      setTranslations(previous => ({ ...previous, [translationKey(target, source)]: result }));
    } catch (err) {
      setTranslationError(err.message || 'Translation unavailable. Please try again.');
    } finally {
      setTranslationBusy(false);
    }
  }
  function renderDescription(inDetails = false) {
    return <div className="cf-translation">
      <p className={inDetails ? 'cf-translation-text' : 'cf-description'} lang={currentTranslation ? targetLanguage : undefined}>{currentTranslation?.translatedText ?? report.description}</p>
      <div className="cf-translation-controls">
        <label className="cf-translation-select">
          <Languages size={15} aria-hidden="true"/>
          <select aria-label={inDetails ? 'Translate report description in details' : 'Translate report description'} value={targetLanguage} disabled={translationBusy} onChange={event => selectTranslation(event.target.value)}>
            <option value="" disabled hidden>Translate</option>
            {TRANSLATION_LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        {targetLanguage && <button type="button" className="cf-translation-link" disabled={translationBusy} onClick={() => selectTranslation('')}>Show original</button>}
      </div>
      {translationBusy && <small className="cf-translation-note" role="status">Translating…</small>}
      {currentTranslation && !translationBusy && <small className="cf-translation-note">{currentTranslation.sameLanguage ? 'Already in selected language' : 'Machine translated'}</small>}
      {translationError && <div className="cf-translation-error" role="alert">{translationError} <button type="button" className="cf-translation-link" disabled={translationBusy} onClick={() => selectTranslation(targetLanguage)}>Retry</button></div>}
      {targetLanguage && !translationBusy && <button type="button" className="cf-translation-link cf-translation-source-toggle" aria-expanded={sourceOptionsOpen} onClick={() => setSourceOptionsOpen(value => !value)}>Change source language</button>}
      {targetLanguage && sourceOptionsOpen && <label className="cf-translation-source">Original language
        <select value={sourceLanguage} disabled={translationBusy} onChange={event => selectTranslation(targetLanguage, event.target.value)}>
          <option value="auto">Auto-detect</option>
          {TRANSLATION_LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
      </label>}
    </div>;
  }

  const actionLock = useRef(false);
  async function submitFlag(event) {
    event.preventDefault();
    if (!reason || actionLock.current || flagBusy || busy || report.is_own_report || report.confirmed_by_me || report.flagged_by_me) return;
    actionLock.current = true;
    setFlagBusy(true); setFlagError('');
    try {
      const result = await api(`/reports/${report.id}/flag`,{method:'POST',body:JSON.stringify({reason,details})});
      setFlagOpen(false); onFlag(report.id,result);
    } catch(err) { setFlagError(err.message); }
    finally { actionLock.current = false; setFlagBusy(false); }
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function changeAction(action, undo = false) {
    if (actionLock.current || busy || flagBusy || report.is_own_report || flagOpen) return;
    if (undo && !(action === 'flag' ? report.flagged_by_me : report.confirmed_by_me)) return;
    if (!undo && (report.confirmed_by_me || report.flagged_by_me || action !== 'confirmation')) return;
    if (!undo && !window.confirm('Confirm only if you have personally observed this reported issue. Continue?')) return;
    actionLock.current = true;
    setBusy(true); setError('');
    try {
      const result = await api(`/reports/${report.id}/${action}`, { method: undo ? 'DELETE' : 'PUT' });
      onConfirmation(report.id, result);
    } catch (err) { setError(err.message); }
    finally { actionLock.current = false; setBusy(false); }
  }
  function openFlag() {
    if (actionLock.current || busy || flagBusy || report.is_own_report || report.confirmed_by_me || report.flagged_by_me) return;
    setDetailOpen(false); setReason(''); setDetails(''); setFlagError(''); setError(''); setFlagOpen(true);
  }
  const isHeat = report.category === CATEGORIES[0];
  const CategoryIcon = isHeat ? Sun : Snowflake;
  function renderActions() {
    const locked = busy || flagBusy || flagOpen;
    const confirmed = !!report.confirmed_by_me;
    const flagged = !!report.flagged_by_me;
    return <>
      <div className="cf-card-actions cf-exclusive-actions" aria-busy={busy || flagBusy}>
        <div className={`cf-action-group cf-action-confirm${confirmed ? ' is-selected' : ''}`}>
          <button type="button" className="cf-action-main" aria-pressed={confirmed} disabled={locked || report.is_own_report || confirmed || flagged} onClick={() => changeAction('confirmation')}><CheckCircle2 size={17}/><span>{report.is_own_report ? 'Your report' : confirmed ? 'Confirmed' : 'Confirm report'}</span></button>
          {confirmed && !report.is_own_report && <button type="button" className="cf-action-undo" disabled={locked} title="Undo confirmation" aria-label="Undo confirmation" onClick={() => changeAction('confirmation', true)}><Undo2 size={16}/></button>}
        </div>
        {!report.is_own_report && <div className={`cf-action-group cf-action-flag${flagged ? ' is-selected' : ''}`}>
          <button type="button" className="cf-action-main" aria-pressed={flagged} disabled={locked || confirmed || flagged} onClick={openFlag}><Flag size={16}/><span>{flagged ? 'Flagged' : 'Flag report'}</span></button>
          {flagged && <button type="button" className="cf-action-undo" disabled={locked} title="Undo flag" aria-label="Undo flag" onClick={() => changeAction('flag', true)}><Undo2 size={16}/></button>}
        </div>}
      </div>
      {busy && <small className="cf-action-progress" role="status">Updating…</small>}
      {error && <small className="cf-action-error" role="alert">{error}</small>}
    </>;
  }
  return <article className={`cf-card ${isHeat ? "cf-heat" : "cf-cooling"}`}>
    <div className="cf-author"><span className="cf-avatar"><img src={`/community-avatars/${report.community_avatar || 'cat'}.svg`} alt=""/></span><div><strong>{report.community_username || 'Community member'}</strong><small>{dt(report.published_at)}</small></div></div>
    <ReportPhoto key={JSON.stringify(report.images)} images={report.images}/>
    <div className="cf-body">
      <div className="cf-labels"><span className="cf-category">{report.area || "Kuala Lumpur"}</span>{report.admin_reviewed && <span className="cf-reviewed">Admin reviewed</span>}</div>
      <h3 className="cf-category-title"><CategoryIcon size={18}/>{report.category}</h3>
      <p className="cf-location"><MapPin size={16}/><span>{report.location_text}</span></p>
      {typeof report.location_has_coordinates === "boolean" && <small className="rd-note">{report.location_has_coordinates ? "Location coordinates recorded" : "User-provided location"}</small>}
      {renderDescription()}
      <button type="button" className="cf-details" aria-haspopup="dialog" onClick={()=>setDetailOpen(true)}>View details</button>
      <div className="cf-footer"><div className="cf-assessment"><ShieldCheck size={15}/> AI photo relevance: <strong className={`cf-relevance cf-${report.ai_relevance || 'unknown'}`}>{RELEVANCE[report.ai_relevance] || 'Not assessed'}</strong></div>
      <div className="cf-confirmation">
        <span>{report.confirmation_count ?? 0} community {(report.confirmation_count ?? 0) === 1 ? "confirmation" : "confirmations"}</span>
        {renderActions()}
        {detailOpen && !flagOpen && <ViewportModal wide labelledBy={`cf-detail-${report.id}`} onClose={()=>setDetailOpen(false)}><div className={`rd-dialog cf-report-dialog ${isHeat ? "rd-theme-heat" : "rd-theme-cooling"}`}>
          <header className="rd-header"><div><small>COMMUNITY REPORT</small><h2 id={`cf-detail-${report.id}`}>Report details</h2></div><button type="button" className="rd-close" aria-label="Close report details" onClick={()=>setDetailOpen(false)}><X size={22}/></button></header>
          <div className="rd-columns"><section className="rd-evidence"><h3>Supporting evidence</h3><ReportPhoto images={report.images} assessments={report.image_assessments} showAssessment/></section><section className="rd-info">
          <div className="cf-author"><span className="cf-avatar"><img src={`/community-avatars/${report.community_avatar || 'cat'}.svg`} alt=""/></span><div><strong>{report.community_username || 'Community member'}</strong><small>{dt(report.published_at)}</small></div></div>
          <div className="cf-labels"><span className="cf-category">{report.area || 'Kuala Lumpur'}</span>{report.admin_reviewed && <span className="cf-reviewed">Admin reviewed</span>}</div><h3 className={`rd-category ${isHeat?'rd-heat':'rd-cooling'}`}><CategoryIcon size={18}/>{report.category}</h3>
          <div className="rd-section"><h3>Description</h3>{renderDescription(true)}</div><div className="rd-section"><h3><MapPin size={17}/> Incident location</h3><p>{report.location_text}</p>{typeof report.location_has_coordinates === "boolean" && <p className="rd-note">{report.location_has_coordinates ? "Location coordinates recorded" : "User-provided location (not automatically verified)"}</p>}</div><div className="rd-section"><h3>Report assessment</h3><div className="cf-assessment"><ShieldCheck size={15}/> AI photo relevance: <strong className={`cf-${report.ai_relevance || 'unknown'}`}>{RELEVANCE[report.ai_relevance] || 'Not assessed'}</strong></div><p className="rd-note">AI assesses photo relevance, not whether the incident is genuine.</p><p>{report.confirmation_count ?? 0} community confirmations</p></div>{renderActions()}</section></div><footer className="rd-footer"><button type="button" onClick={()=>setDetailOpen(false)}>Close details</button></footer></div></ViewportModal>}
        {flagOpen && <ViewportModal labelledBy={`flag-title-${report.id}`} onClose={()=>{if(!flagBusy)setFlagOpen(false);}}>
          <form className="cf-flag-form" onSubmit={submitFlag}>
            <header className="cf-flag-header">
              <span className="cf-flag-symbol"><Flag size={22}/></span>
              <div><h2 id={`flag-title-${report.id}`}>Flag report</h2><p>Help keep our community information reliable.</p></div>
              <button className="cf-flag-close" type="button" aria-label="Close flag report" disabled={flagBusy} onClick={()=>setFlagOpen(false)}><X size={20}/></button>
            </header>
            <fieldset className="cf-flag-reasons" disabled={flagBusy}>
              <legend>Why are you flagging this report?</legend>
              {FLAG_REASONS.map(([value,label,ReasonIcon])=><label key={value} className={`cf-flag-option${reason===value?' selected':''}`}>
                <ReasonIcon size={19} aria-hidden="true"/><span>{label}</span>
                <input type="radio" name="flag-reason" value={value} checked={reason===value} onChange={()=>setReason(value)} required/>
              </label>)}
            </fieldset>
            <div className="cf-flag-details">
              <label htmlFor={`flag-details-${report.id}`}>Additional details <span>(optional)</span></label>
              <textarea id={`flag-details-${report.id}`} rows={3} maxLength={500} placeholder="Tell us more about the issue..." value={details} onChange={e=>setDetails(e.target.value)} disabled={flagBusy}/>
              <span className="cf-flag-counter">{details.length}/500</span>
            </div>
            {report.confirmed_by_me && <p className="cf-flag-error" role="alert">Undo your confirmation before flagging this report.</p>}
            {report.flagged_by_me && <p className="cf-flag-error" role="alert">You have already flagged this report.</p>}
            <div className="cf-flag-privacy"><ShieldCheck size={20}/><div><strong>Your privacy is protected</strong><p>Your identity is not shown to the report author.</p></div></div>
            {flagError && <p className="cf-flag-error" role="alert">{flagError}</p>}
            <div className="cf-flag-actions"><button type="button" disabled={flagBusy} onClick={()=>setFlagOpen(false)}>Cancel</button><button type="submit" disabled={!reason || flagBusy || busy || report.confirmed_by_me || report.flagged_by_me}><Flag size={16}/>{flagBusy?'Submitting…':'Submit flag'}</button></div>
          </form>
        </ViewportModal>}
      </div></div>
    </div>
  </article>;
}

export default function CommunityFeed() {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('latest');
  const [page, setPage] = useState(1);
  useEffect(() => {
    let active=true,request=0,controller;
    const load=async(initial=false)=>{
      if(document.hidden)return;
      controller?.abort();controller=new AbortController();const id=++request;
      if(initial){setLoading(true);setError('');}
      try{
        const rows=await api('/reports/community',{signal:controller.signal,cache:'no-store'});
        if(active&&id===request){if(!Array.isArray(rows))throw new Error('Invalid report response.');setReports(rows);setError('');}
      }catch(err){if(active&&id===request&&err.name!=='AbortError')setError(err.message);}
      finally{if(active&&id===request)setLoading(false);}
    };
    load(true);
    const refresh=()=>load(false),timer=setInterval(refresh,5000);
    document.addEventListener('visibilitychange',refresh);
    return()=>{active=false;controller?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  }, [revision]);
  const query = search.trim().toLowerCase();
  const filtered = reports.filter(r => (!area || r.area === area) && (!category || r.category === category) && (!query || [r.title,r.description,r.location_text,r.area,r.category].some(v => String(v || '').toLowerCase().includes(query))));
  if (sort === 'oldest') filtered.reverse();
  if (sort === 'confirmed') filtered.sort((a,b) => (b.confirmation_count ?? 0) - (a.confirmation_count ?? 0));
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const update = setter => event => { setter(event.target.value); setPage(1); };
  const onConfirmation = (id, result) => setReports(old => old.map(r => r.id === id ? {...r, ...result} : r));
  const [notice,setNotice] = useState('');
  const onFlag = (id,result) => {setReports(old=>result.removed?old.filter(r=>r.id!==id):old.map(r=>r.id===id?{...r,...result}:r));setNotice(result.removed ? 'Your flag has been submitted. This report is no longer available in the Community Feed.' : 'Thank you. Your flag has been submitted.');};
  const hasFilters = Boolean(search || area || category || sort !== 'latest');
  const resetFilters = () => { setSearch(''); setArea(''); setCategory(''); setSort('latest'); setPage(1); };
  const refresh = () => { setPage(1); setRevision(v => v + 1); };
  return <section className="cf-feed">
    <div className="cf-summary-heading"><strong>Report summary</strong><span>{area || 'All Kuala Lumpur'}{query || category ? ' · Filtered results' : ''}</span></div>
    <div className="cf-stats" aria-label="Filtered published report summary">
      {[{label:'Published reports', count:filtered.length, Icon:ClipboardList, tone:'total', value:''},{label:'Heat concerns', count:filtered.filter(r=>r.category===CATEGORIES[0]).length, Icon:Sun, tone:'heat', value:CATEGORIES[0]},{label:'Cooling issues', count:filtered.filter(r=>r.category===CATEGORIES[1]).length, Icon:Snowflake, tone:'cooling', value:CATEGORIES[1]}].map(({label,count,Icon,tone,value})=><button type="button" className={`cf-stat cf-stat-${tone}`} key={tone} aria-pressed={category===value} onClick={()=>{setCategory(value);setPage(1);}} disabled={loading || !!error}><span className="cf-stat-icon"><Icon size={23}/></span><span className="cf-stat-copy"><strong>{loading || error ? '—' : count}</strong><span>{label}</span></span></button>)}
    </div>
    <div className="cf-filter-panel"><header className="cf-header"><div><h2>Explore reports</h2><p>Find local concerns by area or category.</p></div><button type="button" className="cf-refresh" onClick={refresh} disabled={loading}><RefreshCw size={16}/> Refresh</button></header>
    <div className="cf-filters">
      <label className="cf-search"><Search size={19}/><input aria-label="Search reports" placeholder="Search reports or locations..." value={search} onChange={update(setSearch)}/></label>
      <SearchableSelect label="Filter by area" value={area} options={AREAS} emptyLabel="All areas" onChange={value => { setArea(value); setPage(1); }}/>
      <select aria-label="Filter by category" value={category} onChange={update(setCategory)}><option value="">All categories</option>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select>
      <select aria-label="Sort reports" value={sort} onChange={update(setSort)}><option value="latest">Newest first</option><option value="oldest">Oldest first</option><option value="confirmed">Most confirmed</option></select>
    </div>
    <div className="cf-filter-results"><span aria-live="polite">{loading ? 'Loading reports…' : error ? 'Reports unavailable' : `Showing ${filtered.length} of ${reports.length} ${reports.length === 1 ? 'report' : 'reports'}`}</span><button type="button" onClick={resetFilters} disabled={!hasFilters}><FilterX size={14}/> Clear filters</button></div>
    </div>
    {notice && <p role="status" className="cf-note">{notice}</p>}
    <p className="cf-note">AI photo relevance assesses the match to the report category, not whether the incident is genuine.</p>
    {loading ? <div className="empty" role="status">Loading community reports…</div> : error ? <div className="empty" role="alert"><p>{error}</p><button type="button" onClick={refresh}>Try again</button></div> : <>
      {visible.length ? <div className="cf-grid">{visible.map(report => <FeedCard key={report.id} report={report} onConfirmation={onConfirmation} onFlag={onFlag}/>)}</div> : <div className="empty"><Users size={32}/><b>{reports.length ? 'No matching reports' : 'No published reports yet'}</b><p>{reports.length ? 'Try changing your search or filters.' : 'Published community reports will appear here.'}</p></div>}
      {totalPages > 1 && <nav className="cf-pagination" aria-label="Report pages"><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage} of {totalPages}</span><button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button></nav>}
    </>}
  </section>;
}
