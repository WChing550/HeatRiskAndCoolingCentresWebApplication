import React, { useState, useEffect } from 'react';
import { Search, MapPin, Images, ChevronLeft, ChevronRight, FileText, Clock3, CheckCircle2, XCircle, X, Flag, ShieldCheck, Plus, Sun, Snowflake, Info, FilterX } from 'lucide-react';
import '../../my-reports-publication.css';
import { ViewportModal } from '../../components/Shared.jsx';

const categories = ['Unsafe heat conditions', 'Cooling centre issue'];
const category = r => ['heat exposure','unsafe outdoor condition','unsafe heat condition','unsafe heat conditions'].includes((r.category || '').toLowerCase()) ? categories[0] : r.category;
const photos = r => Array.isArray(r.images) && r.images.length ? r.images.filter(Boolean) : r.image_url ? [r.image_url] : [];
const labels = { published: 'Published', under_review: 'Pending review', removed: 'Removed', rejected: 'Rejected', unpublished: 'Unpublished' };
const publication = r => Object.hasOwn(labels, r.publication_status) ? r.publication_status : 'unpublished';
const tones = { published: 'approved', under_review: 'pending', removed: 'removed', rejected: 'rejected', unpublished: 'legacy' };
const aiLabels = { relevant: 'Relevant', partially_relevant: 'Partially relevant', category_mismatch: 'Category mismatch', unrelated: 'Unrelated' };
function ReportStatus({ report }) {
  const state = publication(report);
  return <span className={'pill mr-status-' + state + ' ' + tones[state]}>{labels[state]}</span>;
}
function ModerationNotice({ report, detailed = false }) {
  const state = publication(report);
  if (!['removed', 'rejected'].includes(state)) return null;
  const removed = state === 'removed';
  const flagged = report.removal_reason === 'community_flags';
  const Icon = removed ? Flag : XCircle;
  const reason = removed
    ? (flagged ? (detailed ? 'This report was automatically removed from the Community Feed following community flags.' : 'Removed following community flags.') : 'This report is no longer visible in the Community Feed.')
    : (report.review_note?.trim() || 'No administrator feedback was provided.');
  if (detailed) return <section className={`rd-section mr-moderation-details mr-moderation-details-${state}`}>
    <h3><Icon size={17} aria-hidden="true"/>{removed ? 'Removal details' : 'Administrator feedback'}</h3>
    <p className="mr-moderation-detail-reason">{reason}</p>
    <p className="mr-moderation-guidance">{removed ? 'Please ensure future reports contain accurate information and relevant supporting photos.' : 'Please address the feedback before submitting a new report.'}</p>
    <p className="mr-moderation-detail-impact"><Info size={15} aria-hidden="true"/><span>This {removed ? 'removal' : 'rejection'} counts towards your account violation total.</span></p>
  </section>;
  return <div className={`mr-moderation mr-moderation-${state}`}>
    <div className="mr-moderation-heading"><Icon size={18} aria-hidden="true"/><strong>{removed ? (flagged ? 'Community moderation' : 'Report removed') : 'Administrator review'}</strong></div>
    <p className="mr-moderation-reason">{reason}</p>
  </div>;
}

function Assessment({ report }) {
  return <div className="mr-assessment">
    <span className={`mr-ai-${report.ai_relevance || 'unknown'}`}>AI photo relevance: <strong>{aiLabels[report.ai_relevance] || 'Not assessed'}</strong></span>
    {report.status === 'approved' && report.reviewed_at && <span className="mr-reviewed"><ShieldCheck size={15}/> Admin reviewed</span>}
  </div>;
}
const summaries = [
  ['all','Total reports',FileText], ['published','Published',CheckCircle2],
  ['under_review','Pending review',Clock3], ['removed','Removed',Flag], ['rejected','Rejected',XCircle]
];
const PAGE_SIZE = 6;

function CardPhotos({ report, asset, onOpen }) {
  const [index, setIndex] = useState(0);
  const images = photos(report);
  const current = Math.min(index, Math.max(0, images.length - 1));
  return <div className="mr-card-carousel">
    <button type="button" className="mr-cover" aria-label={`View report ${report.id} details`} onClick={onOpen}>
      {images.length ? <img loading="lazy" src={asset(images[current])} alt={`Report evidence ${current + 1} of ${images.length}`}/> : <span className="mr-no-photo"><Images size={30}/>No photos</span>}
    </button>
    {images.length > 0 && <span className="mr-photo-count" aria-live="polite">{current + 1} / {images.length}</span>}
    {images.length > 1 && <>
      <button type="button" className="mr-card-arrow mr-card-prev" aria-label="Previous photo" onClick={() => setIndex((current + images.length - 1) % images.length)}><ChevronLeft size={20}/></button>
      <button type="button" className="mr-card-arrow mr-card-next" aria-label="Next photo" onClick={() => setIndex((current + 1) % images.length)}><ChevronRight size={20}/></button>
    </>}
  </div>;
}

function Gallery({ report, asset }) {
  const [index, setIndex] = useState(0);
  const images = photos(report);
  const current = Math.min(index, Math.max(0, images.length - 1));
  const assessment = Array.isArray(report.image_assessments)
    ? report.image_assessments.find(item => item.image_url === images[current])
    : null;
  const relevance = assessment?.relevance === 'partially_relevant' && assessment?.reason === 'category_mismatch' ? 'category_mismatch' : Object.hasOwn(aiLabels, assessment?.relevance) ? assessment.relevance : 'unknown';
  if (!images.length) return <p className="mr-muted">No evidence photos submitted.</p>;
  return <div className="mr-gallery">
    <div className="mr-stage"><img src={asset(images[current])} alt={`Submitted evidence ${current + 1}`} />
      {images.length > 1 && <><button type="button" className="mr-prev" aria-label="Previous photo" disabled={current === 0} onClick={() => setIndex(current - 1)}><ChevronLeft /></button><button type="button" className="mr-next" aria-label="Next photo" disabled={current === images.length - 1} onClick={() => setIndex(current + 1)}><ChevronRight /></button></>}
      <span className="mr-photo-count">{current + 1} / {images.length}</span>
    </div>
    <div className={`mr-photo-assessment mr-photo-assessment-${relevance}`} aria-live="polite"><ShieldCheck size={15}/><span>Photo {current + 1} · <strong>{aiLabels[relevance] || 'Not assessed'}</strong></span></div>
    {images.length > 1 && <div className="mr-thumbs">{images.map((url, i) => <button type="button" key={i} aria-label={`View photo ${i + 1}`} aria-pressed={current === i} onClick={() => setIndex(i)}><img src={asset(url)} alt="" /></button>)}</div>}
  </div>;
}

export default function MyReports({ ctx }) {
  const { user, page, reports = [], asset, dt, setPage } = ctx;
  useEffect(()=>{if(!user||page!=='myreports')return;const timer=setInterval(()=>{if(!document.hidden)ctx.refresh();},30000);return()=>clearInterval(timer);},[user?.id,page]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [kind, setKind] = useState('all');
  const [sort, setSort] = useState('newest');
  const [number, setNumber] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  useEffect(() => { setNumber(1); }, [query, status, kind, sort]);
  const selected = reports.find(r => String(r.id) === selectedId);
  const kinds = [...new Set([...categories, ...reports.map(category).filter(Boolean)])];
  const filtered = reports.filter(r => (status === 'all' || publication(r) === status) && (kind === 'all' || category(r) === kind) && [r.id, r.title, r.description, r.location_text, r.area, category(r)].join(' ').toLowerCase().includes(query.trim().toLowerCase())).sort((a,b) => (sort === 'newest' ? -1 : 1) * (new Date(a.created_at) - new Date(b.created_at)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(number, pages);
  const reset = () => { setQuery(''); setStatus('all'); setKind('all'); setSort('newest'); setNumber(1); };
  if (!user || page !== 'myreports') return null;
  return <section className="mr-dashboard">
    <div className="mr-hero"><div><small>PERSONAL REPORT DASHBOARD</small><h2>My Reports</h2><p>Track your contributions, evidence and review decisions in one place.</p></div><FileText size={68} aria-hidden="true"/></div>
    <div className="mr-summary">{summaries.map(([key,label,Icon]) => <button type="button" key={key} className={`mr-stat ${key}`} aria-pressed={status === key} onClick={() => setStatus(key)}><span className="mr-stat-icon"><Icon size={23}/></span><span><small>{label}</small><strong>{key === 'all' ? reports.length : reports.filter(r => publication(r) === key).length}</strong></span></button>)}</div>
    <div className="mr-policy-note"><span className="mr-policy-icon"><ShieldCheck size={19} aria-hidden="true"/></span><span className="mr-policy-copy"><strong>Account moderation</strong><span>Removed and rejected reports count as violations.</span></span><span className="mr-policy-limit"><strong>20 violations</strong><span>Automatic account deactivation</span></span></div>
    {reports.some(r => publication(r) === 'unpublished') && <p className="mr-muted">{reports.filter(r => publication(r) === 'unpublished').length} unpublished reports from earlier submissions. <button type="button" className="mr-legacy-link" onClick={() => setStatus('unpublished')}>View unpublished</button></p>}
    <div className="mr-filter-panel"><h3>Your submissions</h3><div className="mr-toolbar"><label className="mr-search"><Search size={18}/><input aria-label="Search reports" placeholder="Search reports or locations…" value={query} onChange={e => setQuery(e.target.value)}/></label><select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}><option value="all">All statuses</option>{Object.entries(labels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select><select aria-label="Filter by category" value={kind} onChange={e => setKind(e.target.value)}><option value="all">All categories</option>{kinds.map(k => <option key={k}>{k}</option>)}</select><select aria-label="Sort reports" value={sort} onChange={e => setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></div>
    <div className="mr-results"><span>Showing {filtered.length} of {reports.length} {reports.length === 1 ? 'report' : 'reports'}</span><button type="button" onClick={reset} disabled={!(query || status !== 'all' || kind !== 'all' || sort !== 'newest')}><FilterX size={14}/> Clear filters</button></div></div>
    <div className="mr-grid">{filtered.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(r => { return <article className={`mr-card ${category(r) === categories[0] ? 'mr-heat' : category(r) === categories[1] ? 'mr-cooling' : ''}`} key={r.id}>
      <CardPhotos report={r} asset={asset} onOpen={() => setSelectedId(String(r.id))}/>
      <div className="mr-card-body"><div className="mr-meta"><ReportStatus report={r}/><small>#{r.id} · {dt(r.created_at)}</small></div><h3 className="mr-category">{category(r) === categories[0] ? <Sun size={17}/> : category(r) === categories[1] ? <Snowflake size={17}/> : null}{category(r)}</h3><Assessment report={r}/><p className="mr-muted">{r.confirmation_count ?? 0} community confirmations</p><p className="mr-description">{r.description}</p><p className="mr-location"><MapPin size={15}/><span>{r.area ? `${r.area} · ` : ''}{r.location_text}</span></p><ModerationNotice report={r}/><button type="button" className="mr-detail" onClick={() => setSelectedId(String(r.id))}>View details <ChevronRight size={17}/></button></div>
    </article>; })}</div>
    {!filtered.length && <div className="mr-empty"><div className="mr-empty-icon"><FileText size={36}/></div><h3>{reports.length ? 'No matching reports' : 'No reports yet'}</h3><p>{reports.length ? 'Try changing your search or filters.' : 'Submit a report to help improve heat safety.'}</p>{reports.length > 0 ? <button type="button" className="mr-action" onClick={reset}>Clear filters</button> : <button type="button" className="mr-action" onClick={() => setPage('submit')}><Plus size={17}/> Submit your first report</button>}</div>}
    {pages > 1 && <div className="mr-pagination"><button type="button" aria-label="Previous page" disabled={current === 1} onClick={() => setNumber(current-1)}><ChevronLeft/></button><span>Page {current} of {pages}</span><button type="button" aria-label="Next page" disabled={current === pages} onClick={() => setNumber(current+1)}><ChevronRight/></button></div>}
    {selected && <ViewportModal wide onClose={() => setSelectedId(null)} labelledBy="mr-dialog-title"><div className="mr-dialog rd-dialog">
      <header className="rd-header"><div><small>REPORT #{selected.id}</small><h2 id="mr-dialog-title">Report details</h2><p>Submitted {dt(selected.created_at)}</p></div><button type="button" className="rd-close" aria-label="Close report details" onClick={() => setSelectedId(null)}><X size={22}/></button></header>
      <div className="rd-columns"><section className="rd-evidence"><h3>Supporting evidence <small>({photos(selected).length})</small></h3><Gallery key={selected.id} report={selected} asset={asset}/></section>
      <section className="rd-info"><div className="mr-meta"><ReportStatus report={selected}/><small>{selected.area || 'Not recorded'}</small></div><h3 className={`rd-category ${category(selected) === categories[0] ? 'rd-heat' : 'rd-cooling'}`}>{category(selected) === categories[0] ? <Sun size={18}/> : <Snowflake size={18}/>} {category(selected)}</h3><div className="rd-section"><h3>Description</h3><p>{selected.description}</p></div><div className="rd-section"><h3><MapPin size={17}/> Incident location</h3><p>{selected.location_text}</p></div><div className="rd-section"><h3>Report assessment</h3><Assessment report={selected}/><p className="rd-note">AI assesses photo relevance, not whether the incident is genuine.</p><p>{selected.confirmation_count ?? 0} community confirmations</p></div>{publication(selected) === 'under_review' && <p className="mr-muted">Awaiting administrator review. Not visible in Community Feed.</p>}<ModerationNotice report={selected} detailed/>{(publication(selected) !== 'removed' && ((publication(selected) !== 'rejected' && selected.review_note) || selected.review_image_url)) && <div className="mr-feedback">{publication(selected) !== 'rejected' && <><h3>Administrator feedback</h3><p>{selected.review_note || 'No review note provided.'}</p></>}{selected.review_image_url && <><h4>Administrator review photo</h4><img src={asset(selected.review_image_url)} alt="Administrator review evidence"/></>}</div>}</section></div><footer className="rd-footer"><button type="button" onClick={() => setSelectedId(null)}>Close details</button></footer></div></ViewportModal>}
  </section>;
}
