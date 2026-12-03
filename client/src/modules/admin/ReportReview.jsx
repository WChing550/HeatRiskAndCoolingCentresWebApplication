import React,{useEffect,useMemo,useState} from 'react';
import {Search,Eye,Flag,RefreshCw,UserRound} from 'lucide-react';
import ReportReviewModal from './ReportReviewModal.jsx';
import {REPORT_LABELS,reportState,reportTone} from '../../lib/reportStatus.js';
const states=['published','under_review','temporarily_hidden','removed','rejected'];
const relevance={relevant:'Relevant',partially_relevant:'Partially relevant',unrelated:'Not relevant'};

function ReportAccount({report,asset}){
  return <div className="report-account">
    <span className="report-account-photo">{report.reporter_avatar
      ?<img src={asset(report.reporter_avatar)} alt={`${report.reporter_name||'Reporter'} profile`} loading="lazy"/>
      :<UserRound size={25} aria-hidden="true"/>}</span>
    <div className="report-account-text">
      <b className="report-community-top">{report.community_username||'Not assigned'}</b>
      <span className="report-real-name">{report.reporter_name||'Name not available'}</span>
      <small>@{report.reporter_username||'Not available'}</small>
      <span className="report-account-email">{report.reporter_email||'Email not available'}</span>
    </div>
  </div>;
}

export default function ReportReview({ctx}){
  const {page,isAdmin,reports=[],Panel,refresh,E:setError,S:setSuccess,asset,dt,Field,Photo}=ctx;
  const [selectedId,S]=useState(null),[query,Q]=useState(''),[filter,F]=useState('all');
  useEffect(()=>{if(!isAdmin||page!=='reports')return;const t=setInterval(()=>{if(!document.hidden)refresh();},15000);return()=>clearInterval(t);},[isAdmin,page,refresh]);
  const rows=useMemo(()=>reports.filter(r=>(filter==='all'||reportState(r)===filter)&&[r.title,r.location_text,r.category,r.reporter_name,r.reporter_email,r.reporter_username,r.community_username].join(' ').toLowerCase().includes(query.trim().toLowerCase())),[reports,filter,query]);
  const selected=reports.find(r=>String(r.id)===String(selectedId));
  if(page!=='reports'||!isAdmin)return null;
  return <section className="report-review-page">
    <div className="publication-summary reports-summary" aria-label="Report publication status">
      {states.map(state=><button type="button" key={state} className={'publication-stat '+state} aria-pressed={filter===state} onClick={()=>F(filter===state?'all':state)}><span><i/>{REPORT_LABELS[state]}</span><strong>{reports.filter(r=>reportState(r)===state).length}</strong></button>)}
    </div>
    <div className="toolbar">
      <label className="search"><Search size={18}/><input aria-label="Search reports and reporter identities" placeholder="Search report, location, name, email or community username…" value={query} onChange={e=>Q(e.target.value)}/></label>
      <select aria-label="Filter report publication status" value={filter} onChange={e=>F(e.target.value)}><option value="all">All reports</option>{states.map(s=><option key={s} value={s}>{REPORT_LABELS[s]}</option>)}</select>
      <button type="button" className="btn secondary" onClick={refresh}><RefreshCw size={16}/>Refresh</button>
    </div>
    <Panel title="Community report review" sub={`${rows.length} ${rows.length===1?'report':'reports'} · Published reports are view-only. Review requests and temporarily hidden reports have separate actions.`}>
      {rows.length?<div className="tablewrap report-review-table-wrap"><table className="admin-report-table" aria-label="Community reports and account identities">
        <colgroup><col className="report-account-col"/><col className="report-content-col"/><col className="report-ai-col"/><col className="report-state-col"/><col className="report-action-col"/></colgroup>
        <thead><tr><th scope="col">Account identity</th><th scope="col">Report</th><th scope="col">AI photo check</th><th scope="col">Publication</th><th scope="col">Actions</th></tr></thead>
        <tbody>{rows.map(r=><tr key={r.id}>
          <td><ReportAccount report={r} asset={asset}/></td>
          <td><div className="report-row-info"><b>{r.title||r.category}</b><small>{r.location_text}</small><small>{dt(r.created_at)}</small></div></td>
          <td><span className={'pill '+(r.ai_relevance==='unrelated'?'rejected':'verified')}>{relevance[r.ai_relevance]||'Not assessed'}</span></td>
          <td><span className={'pill '+reportTone(reportState(r))}>{REPORT_LABELS[reportState(r)]}</span>{Number(r.flag_count)>0&&<small className="report-flag-count"><Flag size={14}/>{r.flag_count} active flags</small>}</td>
          <td><button type="button" className="btn secondary small report-row-action" onClick={()=>S(r.id)}><Eye size={16}/>{['under_review','temporarily_hidden'].includes(reportState(r))?'Review':'View'}</button></td>
        </tr>)}</tbody>
      </table></div>:<p className="empty">No reports match these filters.</p>}
    </Panel>
    <ReportReviewModal selected={selected} isAdmin={isAdmin} setSelected={value=>S(value?.id||null)} refresh={refresh} setError={setError} setSuccess={setSuccess} asset={asset} dt={dt} Field={Field} Photo={Photo}/>
  </section>;
}
