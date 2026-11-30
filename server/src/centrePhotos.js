import fs from 'node:fs/promises';

export const MAX_CENTRE_PHOTOS = 10;
export const savedPhotos = row => [...new Set(row?.image_urls?.length ? row.image_urls : row?.image_url ? [row.image_url] : [])];
const bad = message => Object.assign(new Error(message), { status: 400 });

export function parseCentreAccess(body, previous = null) {
  const policy = body.accessPolicy === undefined ? previous?.access_policy || 'no_purchase' : body.accessPolicy;
  const rawNotes = body.accessNotes === undefined ? previous?.access_notes || '' : body.accessNotes;
  if (!['no_purchase', 'purchase_required'].includes(policy)) throw bad('Choose a valid purchase policy.');
  if (typeof rawNotes !== 'string' || rawNotes.trim().length > 500) throw bad('Visiting notes must be text of at most 500 characters.');
  return { policy, notes: rawNotes.trim() };
}

export function resolvePhotoOrder(raw, uploaded, previous = [], legacy = false) {
  if (raw == null) {
    const result = legacy && uploaded.length ? uploaded : [...previous, ...uploaded];
    if (result.length > MAX_CENTRE_PHOTOS) throw bad('A centre can have up to 10 photos.');
    return result;
  }
  let order;
  try { order = JSON.parse(raw); } catch { throw bad('Invalid photo order.'); }
  if (!Array.isArray(order) || order.length > MAX_CENTRE_PHOTOS) throw bad('A centre can have up to 10 photos.');
  const used = new Set(), newUsed = new Set();
  const photos = order.map(token => {
    if (typeof token !== 'string' || used.has(token)) throw bad('Invalid or duplicate photo reference.');
    used.add(token);
    if (token.startsWith('existing:')) {
      const url = token.slice(9);
      if (!previous.includes(url)) throw bad('A retained photo must already belong to this centre.');
      return url;
    }
    if (/^new:\d+$/.test(token)) {
      const index = Number(token.slice(4));
      if (!Number.isSafeInteger(index) || !uploaded[index] || newUsed.has(index)) throw bad('Invalid new photo reference.');
      newUsed.add(index); return uploaded[index];
    }
    throw bad('Invalid photo reference.');
  });
  if (newUsed.size !== uploaded.length) throw bad('Each uploaded photo must appear once in the gallery.');
  return photos;
}

export async function validateImage(file) {
  const handle = await fs.open(file.path, 'r');
  const bytes = Buffer.alloc(12);
  try { await handle.read(bytes, 0, 12, 0); } finally { await handle.close(); }
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!(file.mimetype === 'image/png' && png || file.mimetype === 'image/jpeg' && jpeg || file.mimetype === 'image/webp' && webp)) throw bad('The uploaded file is not a valid JPG, PNG or WebP image.');
}

export function centreLocationChanged(previous, next) {
  return Boolean(previous && (String(previous.address || '').trim() !== String(next.address || '').trim() || Number(previous.latitude) !== Number(next.latitude) || Number(previous.longitude) !== Number(next.longitude)));
}

export function registerCentrePhotoRoutes(app,{auth,admin}) {
  app.post('/api/admin/centres',auth,admin,(_q,s)=>s.status(410).json({error:'Centres are imported through OSM. Edit missing information using Details in Cooling Centres.'}));
  app.put('/api/admin/centres/:id',auth,admin,(_q,s)=>s.status(410).json({error:'Use the Cooling Centres Details dialog to edit and run AI verification.'}));
}
