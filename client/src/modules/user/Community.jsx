import React from 'react';
import { Users, ClipboardList, Plus, Sun } from 'lucide-react';
import MyReports from './MyReports.jsx';
import SubmitReport from './SubmitReport.jsx';
import CommunityFeed from './CommunityFeed.jsx';

export default function Community({ ctx }) {
  const { page, setPage } = ctx;
  if (page === 'submit') return <section className="community-workspace">
    <SubmitReport ctx={ctx}/>
  </section>;
  return <section className="community-workspace">
    {page !== 'myreports' && <div className="community-hero">
      <div className="community-hero-copy"><span className="community-eyebrow"><Sun size={16}/> HEATSAFE KL COMMUNITY</span><h2>Together for a cooler Kuala Lumpur.</h2><p>Share local concerns and help build a safer, heat-resilient community.</p><button type="button" className="community-hero-action" onClick={() => setPage('submit')}><Plus size={18}/> Submit a report</button></div>
      <svg className="community-city" viewBox="0 0 280 160" aria-hidden="true"><circle cx="214" cy="40" r="29" fill="#f6ca78"/><circle cx="214" cy="40" r="39" fill="none" stroke="#f6ca78" strokeOpacity=".25" strokeWidth="8"/><path d="M12 148H268" stroke="#a5d4c5" strokeWidth="2"/><g fill="#8bc5b6"><rect x="30" y="79" width="45" height="69" rx="5"/><rect x="185" y="92" width="42" height="56" rx="5"/></g><g fill="#d6eee5"><path d="M91 148V47H99V31H107V13H111V31H119V47H127V148Z"/><path d="M143 148V47H151V31H159V13H163V31H171V47H179V148Z"/><rect x="127" y="76" width="16" height="8"/></g><g stroke="#478e83" strokeWidth="3">{[60,73,86,99,112,125,138].map(y=><path key={y} d={`M98 ${y}h22 M150 ${y}h22`}/>)}</g><g fill="#a8d9a8"><ellipse cx="16" cy="119" rx="13" ry="22"/><ellipse cx="250" cy="115" rx="17" ry="26"/></g><path d="M16 148V120M250 148V115" stroke="#c4e1bc" strokeWidth="3"/></svg>
    </div>}
    <div className="community-bar">
      <nav className="community-tabs" aria-label="Community sections">
        <button type="button" aria-current={page === 'community' ? 'page' : undefined} onClick={() => setPage('community')}><Users size={17}/> Community Feed</button>
        <button type="button" aria-current={page === 'myreports' ? 'page' : undefined} onClick={() => setPage('myreports')}><ClipboardList size={17}/> My Reports</button>
      </nav>
      {page === 'myreports' && <button type="button" className="btn primary" onClick={() => setPage('submit')}><Plus size={17}/> Submit report</button>}
    </div>
    {page === 'myreports' ? <MyReports ctx={ctx}/> : <CommunityFeed/>}
  </section>;
}
