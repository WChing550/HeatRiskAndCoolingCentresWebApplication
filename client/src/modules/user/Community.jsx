import React from 'react';
import { Users, ClipboardList, Plus } from 'lucide-react';
import MyReports from './MyReports.jsx';
import SubmitReport from './SubmitReport.jsx';
import CommunityFeed from './CommunityFeed.jsx';

export default function Community({ ctx }) {
  const { page, setPage } = ctx;
  if (page === 'submit') return <section className="community-workspace">
    <SubmitReport ctx={ctx}/>
  </section>;
  return <section className="community-workspace">
    <div className="community-bar">
      <nav className="community-tabs" aria-label="Community sections">
        <button type="button" aria-current={page === 'community' ? 'page' : undefined} onClick={() => setPage('community')}><Users size={17}/> Community Feed</button>
        <button type="button" aria-current={page === 'myreports' ? 'page' : undefined} onClick={() => setPage('myreports')}><ClipboardList size={17}/> My Reports</button>
      </nav>
      <button type="button" className="btn primary" onClick={() => setPage('submit')}><Plus size={17}/> Submit report</button>
    </div>
    {page === 'myreports' ? <MyReports ctx={ctx}/> : <CommunityFeed/>}
  </section>;
}
