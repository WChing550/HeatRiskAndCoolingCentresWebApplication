import { useEffect, useState } from 'react';
export const ADMIN_PAGES = ['overview', 'heat', 'alerts', 'centres', 'reports', 'users', 'trends', 'support', 'profile'];
export function readAdminLocation(id, section, allowed, fallback) {
  try { const value = sessionStorage.getItem(`heatsafe:admin:${id}:${section}`); return allowed.includes(value) ? value : fallback; }
  catch { return fallback; }
}
export function saveAdminLocation(id, section, value) {
  try { sessionStorage.setItem(`heatsafe:admin:${id}:${section}`, value); } catch {}
}
export function useAdminTab(id, section, allowed, fallback) {
  const [tab, setTab] = useState(() => id ? readAdminLocation(id, section, allowed, fallback) : fallback);
  useEffect(() => { if (id && allowed.includes(tab)) saveAdminLocation(id, section, tab); }, [id, section, tab]);
  return [tab, setTab];
}
