export const REPORT_LABELS={published:'Published',under_review:'Under review',temporarily_hidden:'Temporarily hidden',removed:'Removed',rejected:'Rejected',unpublished:'Unpublished'};
export const reportState=r=>Object.hasOwn(REPORT_LABELS,r.publication_status)?r.publication_status:'unpublished';
export const reportTone=s=>({published:'approved',under_review:'pending',temporarily_hidden:'pending',removed:'removed',rejected:'rejected',unpublished:'legacy'}[s]||'legacy');
