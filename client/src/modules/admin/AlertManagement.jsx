import React,{useEffect,useMemo,useState} from 'react';
import {BellRing,Eye,CalendarClock,FileText,Radio,Pencil,Save,X,ShieldCheck,Plus,Trash2} from 'lucide-react';
import {api,status,heatIndexLabel} from '../../lib/api.js';
import {AlertCard,DEFAULT_REMINDERS,alertWindow,reminderIconForText} from '../../components/AlertBanner.jsx';
import {ViewportModal} from '../../components/Shared.jsx';
const when=value=>value?new Date(value).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true})+' MYT':'—';
export default function AlertManagement({ctx}){
  const {Metric,Panel,Empty,E:setError,S:setSuccess}=ctx;
  const [alerts,A]=useState([]),[loading,L]=useState(true),[filter,F]=useState('all'),[viewed,V]=useState(null);
  const [settings,T]=useState(null),[editing,E]=useState(null),[saving,SAVE]=useState(false),[editError,ERR]=useState('');
  async function load(){try{const [rows,template]=await Promise.all([api('/admin/alerts'),api('/admin/alert-reminders')]);A(rows.map(a=>a.origin==='forecast'?{...a,title:`${a.severity} Heat Risk Forecast`,description:heatIndexLabel(a.description)}:a));T(template);}catch(e){setError(e.message);}finally{L(false);}}
  useEffect(()=>{load();const check=()=>{if(!document.hidden)load();};const timer=setInterval(check,60000);document.addEventListener('visibilitychange',check);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',check);};},[]);
  const counts=useMemo(()=>alerts.reduce((r,a)=>({...r,[a.state]:(r[a.state]||0)+1}),{}),[alerts]);
  const visibleAlerts=alerts.filter(a=>['active','expired'].includes(a.state));
  const rows=visibleAlerts.filter(a=>filter==='all'||a.state===filter),detail=alerts.find(a=>String(a.id)===String(viewed));
  const items=settings?.reminders||DEFAULT_REMINDERS;
  function addReminder(){
    if(!editing||editing.items.length>=20)return;
    const next=[...editing.items,''];E(previous=>({...previous,items:next}));
    requestAnimationFrame(()=>document.querySelector(`textarea[aria-label="Reminder ${next.length}"]`)?.focus());
  }
  function removeReminder(index){E(previous=>previous.items.length<=1?previous:{...previous,items:previous.items.filter((_,i)=>i!==index)});}

  async function save(event){event.preventDefault();ERR('');SAVE(true);try{const result=await api('/admin/alert-reminders',{method:'PUT',body:JSON.stringify({reminders:editing.items,revision:editing.revision})});T(result);E(null);await load();setSuccess('Heat safety reminders saved.');}catch(e){ERR(e.message);}finally{SAVE(false);}}
  return <><div className="admin-soft-stats alert-soft-stats" aria-label="Heat alert status">{[['all','All',visibleAlerts.length,'blue'],['active','Live Now',counts.active||0,'mint'],['expired','Expired',counts.expired||0,'slate']].map(([key,label,count,tone])=><button type="button" key={key} className={'admin-soft-stat '+tone} aria-pressed={filter===key} onClick={()=>F(key)}><span><i/>{label}</span><strong>{count}</strong></button>)}</div>
    <section className="panel shared-reminder-panel" aria-label="Shared heat alert reminders"><header><div><h3>Heat Safety Reminders</h3></div>{!editing&&<button type="button" className="btn secondary" disabled={!settings} onClick={()=>{ERR('');E({items:[...items],revision:settings.revision});}}><Pencil size={16}/>Edit shared reminders</button>}</header>
      {editing?<form className="reminder-editor" onSubmit={save}>
        <div className="reminder-editor-grid">{editing.items.map((text,i)=>{const Icon=reminderIconForText(text);return <div className="reminder-input-row" key={i}>
          <label><span className="admin-reminder-editor-label"><b className="admin-reminder-symbol"><Icon size={22} aria-hidden="true"/></b>Reminder {i+1}</span><textarea aria-label={`Reminder ${i+1}`} rows={2} required minLength={3} maxLength={240} disabled={saving} value={text} onChange={e=>E(previous=>({...previous,items:previous.items.map((v,n)=>n===i?e.target.value:v)}))}/></label>
          <button type="button" className="reminder-remove" aria-label={`Remove reminder ${i+1}`} disabled={saving||editing.items.length<=1} onClick={()=>removeReminder(i)}><Trash2 size={16}/>Remove</button>
        </div>;})}</div>
        <div className="reminder-list-controls"><button type="button" className="btn secondary" onClick={addReminder} disabled={saving||editing.items.length>=20}><Plus size={17}/>Add reminder</button><span>{editing.items.length}/20 reminders</span></div>
        {editError&&<p role="alert" className="notice">{editError}</p>}
        <div className="reminder-editor-actions"><button type="submit" className="btn primary" disabled={saving||editing.items.some(t=>t.trim().length<3)||JSON.stringify(editing.items)===JSON.stringify(items)}><Save size={16}/>{saving?'Saving…':'Save shared reminders'}</button><button type="button" className="btn secondary" disabled={saving} onClick={()=>E(null)}>Cancel</button></div>
      </form>:<ol className="shared-reminder-list admin-icon-reminders">{items.map((text,i)=>{const Icon=reminderIconForText(text);return <li key={i}><span>{i+1}</span><b className="admin-reminder-symbol"><Icon size={22} aria-hidden="true"/></b><div className="admin-reminder-copy">{text}</div></li>;})}</ol>}
      

    </section>
    <div className="toolbar"><label className="alert-filter-label">Status<select aria-label="Filter alerts" value={filter} onChange={e=>F(e.target.value)}><option value="all">All</option><option value="active">Live Now</option><option value="expired">Expired</option></select></label></div>
    <Panel title="Forecast heat alerts">
      {loading?<Empty title="Loading alerts…" text="Please wait."/>:rows.length?<div className="tablewrap"><table className="forecast-alert-table"><thead><tr><th>Alert</th><th>Risk</th><th>Location</th><th>Forecast risk window · MYT</th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.map(a=><tr key={a.id}><td><b>{a.title}</b><small>Generated {when(a.created_at)}</small></td><td><span className={'pill '+a.severity}>{a.severity}</span></td><td>{a.affected_area||'Kuala Lumpur'}</td><td>{alertWindow(a)}</td><td><span className={'pill '+a.state}>{a.state==='active'?'Live Now':status(a.state)}</span></td><td><button type="button" className="btn secondary small" onClick={()=>V(a.id)}><Eye size={16}/>View</button></td></tr>)}</tbody></table></div>:<Empty title="No matching alerts" text="Generated forecast alerts appear here automatically."/>}
    </Panel>
    {detail&&<ViewportModal wide onClose={()=>V(null)} labelledBy="heat-alert-view-title"><div className="modalhead"><h2 id="heat-alert-view-title">Heat alert details</h2><button type="button" className="iconbtn" aria-label="Close heat alert details" onClick={()=>V(null)}><X/></button></div><AlertCard automaticReminderIcons showFindCentre={false} alert={detail} statusLabel={detail.state==='active'?'Live Now':status(detail.state)}/></ViewportModal>}
  </>;
}
