import React, { useEffect, useId, useRef, useState } from 'react';
import { Search, ChevronDown, Check } from 'lucide-react';
import './searchable-select.css';

export default function SearchableSelect({ label, value, options, onChange, emptyLabel = 'Select an option', allowEmpty = true, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const root = useRef(null), trigger = useRef(null), search = useRef(null);
  const id = useId();
  const choices = [...(allowEmpty ? [{value:'', text:emptyLabel}] : []), ...options.map(v => ({value:v,text:v}))].filter(o => o.text.toLowerCase().includes(query.trim().toLowerCase()));
  function close(restore = false) { setOpen(false); setQuery(''); if (restore) trigger.current?.focus(); }
  useEffect(() => { if (open) search.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!root.current?.contains(e.target)) { setOpen(false); setQuery(''); } };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => { if (disabled) { setOpen(false); setQuery(''); } }, [disabled]);
  return <div className="hs-area-select" ref={root} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }} onKeyDown={e => { if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(true); } }}>
    <button ref={trigger} type="button" className="hs-area-trigger" aria-label={`${label}: ${value || emptyLabel}`} aria-expanded={open} aria-controls={open ? id : undefined} disabled={disabled} onClick={() => open ? close() : setOpen(true)}><span>{value || emptyLabel}</span><ChevronDown size={16}/></button>
    {open && !disabled && <div className="hs-area-menu" id={id} role="group" aria-label={label}>
      <div className="hs-area-search"><Search size={16}/><input ref={search} aria-label="Search areas" placeholder="Search areas..." value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'ArrowDown') { e.preventDefault(); root.current?.querySelector('.hs-area-option')?.focus(); } }}/></div>
      <div className="hs-area-options">{choices.map(o => <button type="button" className="hs-area-option" key={o.value} aria-pressed={value === o.value} onClick={() => { onChange(o.value); close(true); }} onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling; if (next) next.focus(); else if (e.key === 'ArrowUp') search.current?.focus(); } }}><span>{o.text}</span>{value === o.value && <Check size={16}/>}</button>)}{!choices.length && <p role="status">No matching areas found.</p>}</div>
    </div>}
  </div>;
}
