import React from 'react';
import './pagination.css';
export default function Pagination({ page, total, size, onChange, label = 'places' }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  const numbers = [...new Set([1, page-1, page, page+1, pages])].filter(n => n >= 1 && n <= pages).sort((a,b)=>a-b);
  return <nav className="hs-pagination" aria-label={`${label} pagination`}>
    <small>Showing {(page-1)*size+1}–{Math.min(page*size,total)} of {total} {label}</small>
    <div className="hs-page-buttons">
      <button type="button" disabled={page===1} onClick={()=>onChange(page-1)} aria-label="Previous page">‹</button>
      {numbers.map((n,i)=><React.Fragment key={n}>{i>0 && n-numbers[i-1]>1 && <span>…</span>}<button type="button" aria-current={page===n?'page':undefined} onClick={()=>onChange(n)}>{n}</button></React.Fragment>)}
      <button type="button" disabled={page===pages} onClick={()=>onChange(page+1)} aria-label="Next page">›</button>
    </div>
  </nav>;
}
