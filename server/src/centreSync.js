import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import rateLimit from 'express-rate-limit';
import { pool } from './db.js';
import { insideKL } from './centreLocation.js';
import { contactValue } from './centreContact.js';

const PUBLIC_FILTERS = `[!"office"][!"residential"]
["access"!~"^(private|no|permit|residents|employees|staff|members|students|military|delivery)$",i]
["foot"!~"^(private|no|permit|residents|employees|staff|members|students)$",i]
["building"!~"^(house|apartments|residential|detached|semidetached_house|terrace|terraced_house|bungalow|dormitory|office|industrial|warehouse|hotel|construction)$",i]
["air_conditioning"!~"^(no|false|0)$",i]["fee"!~"^(yes|true|1)$",i]
["membership"!~"^(yes|required|members)$",i]["reservation"!~"^required$",i]
["disused"!~"^yes$",i]["abandoned"!~"^yes$",i]["demolished"!~"^yes$",i]`;
export const OSM_QUERY = `[out:json][timeout:90];
area["boundary"="administrative"]["ISO3166-2"="MY-14"]->.kl;
.kl out ids;
(
  nwr["air_conditioning"~"^(yes|true|1)$",i]${PUBLIC_FILTERS}(area.kl);
  nwr["shop"~"^(mall|department_store|supermarket|books)$",i]${PUBLIC_FILTERS}(area.kl);
  nwr["building"~"^(mall|civic|public)$",i]${PUBLIC_FILTERS}(area.kl);
  nwr["amenity"~"^(library|community_centre|social_centre|townhall|arts_centre)$",i]${PUBLIC_FILTERS}(area.kl);
  nwr["tourism"~"^(museum|gallery)$",i]${PUBLIC_FILTERS}(area.kl);
  nwr["tourism"="information"]["information"="visitor_centre"]${PUBLIC_FILTERS}(area.kl);
  nwr["amenity"~"^(cafe|restaurant|fast_food|food_court|ice_cream)$",i]["indoor_seating"="yes"]${PUBLIC_FILTERS}(area.kl);
  nwr["public_transport"="station"]["indoor"="yes"]${PUBLIC_FILTERS}(area.kl);
);
out meta center;`;
export const MISSING_ADDRESS = 'Address not provided in OpenStreetMap';
export const MISSING_HOURS = 'Opening hours not provided in OpenStreetMap';
const endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const fail = (message, status = 503) => Object.assign(new Error(message), { status });
const clean = (value, max = 500) => typeof value === 'string' ? value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const lower = value => clean(value).toLowerCase();
const yes = value => ['yes', 'true', '1'].includes(lower(value));
const no = value => ['no', 'false', '0', 'free'].includes(lower(value));
const hasValue = (value, values) => lower(value).split(';').some(part => values.includes(part.trim()));
const FOOD = ['cafe', 'restaurant', 'fast_food', 'food_court', 'ice_cream'];
const TYPE_LABELS = { mall: 'Shopping mall', library: 'Library', cafe: 'Café', restaurant: 'Restaurant', fast_food: 'Fast-food restaurant',
  food_court: 'Food court', ice_cream: 'Ice-cream café', community_centre: 'Community centre', social_centre: 'Social centre',
  townhall: 'Public civic hall', arts_centre: 'Arts centre', museum: 'Museum', gallery: 'Gallery', visitor_centre: 'Visitor centre',
  station: 'Public transport waiting area', retail: 'Public retail venue', place_of_worship: 'Public worship venue',
  public_service: 'Public service venue', public_indoor: 'Public indoor venue' };

export function classifyPublicVenue(tags = {}) {
  const amenity = lower(tags.amenity), shop = lower(tags.shop), building = lower(tags.building), tourism = lower(tags.tourism);
  const restricted = ['private', 'no', 'permit', 'residents', 'employees', 'staff', 'members', 'students', 'military', 'delivery'];
  if (['access', 'foot', 'indoor:access'].some(key => hasValue(tags[key], restricted))) return { excluded: 'Restricted or private access' };
  if (Object.hasOwn(tags, 'office') || Object.hasOwn(tags, 'residential') ||
      /^(house|apartments|residential|detached|semidetached_house|terrace|terraced_house|bungalow|dormitory|cabin|office|industrial|warehouse|hotel|construction)$/.test(building))
    return { excluded: 'Home, office or non-public building' };
  if (/^(school|college|university|kindergarten|childcare|prison|police|fire_station|embassy|doctors|dentist|clinic|hospital|nursing_home)$/.test(amenity) ||
      /^(hotel|motel|hostel|guest_house|apartment|chalet|camp_site|caravan_site)$/.test(tourism) ||
      /^(academic|private|school|university)$/.test(lower(tags.library)) ||
      yes(tags.membership) || ['required', 'members'].includes(lower(tags.membership)) || lower(tags.reservation) === 'required')
    return { excluded: 'Restricted-purpose, accommodation or membership venue' };
  if (['disused', 'abandoned', 'demolished'].some(key => yes(tags[key])) || ['construction', 'demolished', 'ruins'].includes(building))
    return { excluded: 'Inactive or under-construction venue' };
  if (no(tags.air_conditioning)) return { excluded: 'Explicitly no air conditioning' };
  const fee = lower(tags.fee), entranceFee = lower(tags['entrance:fee'] || tags['admission:fee']);
  if ((fee && !no(fee) && fee !== 'donation') || (entranceFee && !no(entranceFee) && entranceFee !== 'donation') ||
      yes(tags.ticket_required) || yes(tags['access:ticket'])) return { excluded: 'Entrance, facility or ticket fee required' };
  let type = shop === 'mall' || building === 'mall' ? 'mall'
    : FOOD.includes(amenity) || ['library', 'community_centre', 'social_centre', 'townhall', 'arts_centre', 'place_of_worship'].includes(amenity) ? amenity
      : ['museum', 'gallery'].includes(tourism) ? tourism
        : tourism === 'information' && lower(tags.information) === 'visitor_centre' ? 'visitor_centre'
          : lower(tags.public_transport) === 'station' || lower(tags.railway) === 'station' || amenity === 'bus_station' ? 'station'
            : shop && !['no', 'vacant', 'wholesale', 'trade', 'storage_rental', 'car_repair'].includes(shop) ? 'retail'
              : ['bank', 'post_office', 'public_building'].includes(amenity) ? 'public_service' : null;
  const publicAccess = hasValue(tags.access, ['yes', 'public', 'permissive', 'customers']);
  if (!type && yes(tags.air_conditioning) && publicAccess && !tags.highway && !['parking', 'parking_entrance', 'toilets'].includes(amenity)) type = 'public_indoor';
  if (!type && ['civic', 'public'].includes(building)) type = 'public_indoor';
  if (!type) return { excluded: 'No identifiable public venue purpose' };
  const name = clean(tags['name:en'] || tags.name);
  if (/\b(sdn\.?\s*bhd\.?|pte\.?\s*ltd\.?|holdings?|headquarters|corporate office)\b/i.test(name) &&
      !FOOD.includes(type) && !/\b(mall|shopping|library|museum|gallery|community|supermarket|store)\b/i.test(name))
    return { excluded: 'Corporate entity rather than a named public venue' };
  const knownInMall = lower(tags.location) === 'mall' || Boolean(tags['is_in:mall'] || tags['addr:mall'] || tags['location:mall']);
  if (type === 'cafe' && knownInMall) return { excluded: 'Café explicitly located inside a shopping mall' };
  const hasAC = yes(tags.air_conditioning), hasFreeEntry = no(fee) || fee === 'donation' || no(entranceFee) || entranceFee === 'donation';
  const reasons = [];
  if (!hasAC) reasons.push('Air conditioning not documented');
  if (!hasFreeEntry) reasons.push('No-entry-fee status not documented');
  if (!publicAccess) reasons.push('Public/customer access not documented');
  if (tags['fee:conditional'] || tags['access:conditional']) reasons.push('Conditional entry/access rules need checking');
  if (type === 'cafe') reasons.push('Confirm this café is outside a shopping mall');
  return { venue_type: type, venue_type_label: TYPE_LABELS[type],
    qualification: hasAC && hasFreeEntry && publicAccess && !tags['fee:conditional'] && !tags['access:conditional'] ? 'tag_supported' : 'needs_checks',
    review_reasons: reasons, purchase_hint: FOOD.includes(type) ? 'purchase_required'
      : ['mall', 'library', 'community_centre', 'social_centre', 'townhall', 'arts_centre', 'museum', 'gallery', 'visitor_centre', 'station', 'retail', 'place_of_worship'].includes(type) ? 'no_purchase' : 'unknown',
    purchase_hint_reason: FOOD.includes(type) ? 'Food/drink venue; confirm the customer seating rule' : 'Public browsing/visiting category; confirm venue rules' };
}
const nameKey = name => clean(name).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/\bkuala\s+lumpur\b/g, 'kl').replace(/\b(shopping|centre|center|mall)\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');
const digest = snapshot => crypto.createHash('sha256').update(JSON.stringify({
  name: snapshot.name, address: snapshot.address, operating_hours: snapshot.operating_hours,
  contact: snapshot.contact, latitude: snapshot.latitude, longitude: snapshot.longitude,
  access: snapshot.access, fee: snapshot.fee, air_conditioning: snapshot.air_conditioning,
  lifecycle: snapshot.lifecycle, venue_type: snapshot.venue_type, qualification: snapshot.qualification,
  access_conditional: snapshot.access_conditional, fee_conditional: snapshot.fee_conditional,
  indoor_seating: snapshot.indoor_seating, purchase_hint: snapshot.purchase_hint,
  website: snapshot.website, contact_website: snapshot.contact_website, wikimedia_commons: snapshot.wikimedia_commons,
})).digest('hex');
const distance = (a, b) => {
  const rad = value => Number(value) * Math.PI / 180;
  const lat = rad(Number(a.latitude) - Number(b.latitude)), lon = rad(Number(a.longitude) - Number(b.longitude));
  const h = Math.sin(lat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(lon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
};

export function normaliseOSM(data) {
  if (data?.remark || !Array.isArray(data?.elements)) throw fail('Overpass returned an incomplete result. Existing centres were kept.');
  const areas = data.elements.filter(e => e.type === 'area');
  if (areas.length !== 1) throw fail('The Kuala Lumpur administrative boundary was not resolved uniquely. Nothing was imported.');
  if (data.elements.length > 20000) throw fail('The OSM result is unexpectedly large. Nothing was imported.');
  const seen = new Set(), venues = [], warnings = [], excluded = {};
  for (const element of data.elements) {
    if (element.type === 'area') continue;
    const tags = element.tags || {}, external_id = `${element.type}/${element.id}`;
    const name = clean(tags['name:en'] || tags.name, 180);
    const latitude = Number(element.lat ?? element.center?.lat), longitude = Number(element.lon ?? element.center?.lon);
    if (!['node', 'way', 'relation'].includes(element.type) || !Number.isSafeInteger(element.id) || element.id <= 0 ||
        !name || !insideKL(latitude, longitude)) {
      warnings.push(`${external_id}: missing name or usable Kuala Lumpur coordinates`); continue;
    }
    if (seen.has(external_id)) continue;
    seen.add(external_id);
    const eligibility = classifyPublicVenue(tags);
    if (eligibility.excluded) { excluded[eligibility.excluded] = (excluded[eligibility.excluded] || 0) + 1; continue; }
    const street = [clean(tags['addr:housenumber']), clean(tags['addr:street'])].filter(Boolean).join(' ');
    const address = [...new Set([street, clean(tags['addr:unit']), clean(tags['addr:suburb']),
      [clean(tags['addr:postcode']), clean(tags['addr:city'])].filter(Boolean).join(' '), clean(tags['addr:country'])].filter(Boolean))].join(', ');
    const snapshot = { name, aliases: [...new Set([tags.name, tags['name:en'], tags.official_name, tags.short_name].map(v => clean(v, 180)).filter(Boolean))],
      latitude: Number(latitude.toFixed(7)), longitude: Number(longitude.toFixed(7)), address: address || null,
      operating_hours: clean(tags.opening_hours, 180) || null, contact: clean(tags['contact:phone'] || tags.phone, 100) || null,
      access: clean(tags.access, 80) || null, fee: clean(tags.fee, 80) || null,
      air_conditioning: clean(tags.air_conditioning, 80) || null,
      website: clean(tags.website,1500)||null, contact_website: clean(tags['contact:website'],1500)||null,
      wikimedia_commons: clean(tags.wikimedia_commons,300)||null,
      indoor_seating: clean(tags.indoor_seating, 80) || null,
      access_conditional: clean(tags['access:conditional'], 300) || null, fee_conditional: clean(tags['fee:conditional'], 300) || null,
      ...eligibility,
      lifecycle: ['disused', 'abandoned', 'demolished', 'construction'].find(key => tags[key] === 'yes') || null,
      wikidata: /^Q\d+$/.test(tags.wikidata || '') ? tags.wikidata : null,
      source_url: `https://www.openstreetmap.org/${external_id}`,
      osm_updated_at: Number.isFinite(Date.parse(element.timestamp)) ? new Date(element.timestamp).toISOString() : null };
    venues.push({ external_id, snapshot, hash: digest(snapshot) });
  }
  if (!venues.length) throw fail('OSM returned no usable public-venue candidates in KL. The empty result was not applied.');
  return { venues, skipped: warnings.length, excluded, warnings: warnings.slice(0, 20),
    source_data_at: Number.isFinite(Date.parse(data.osm3s?.timestamp_osm_base)) ? new Date(data.osm3s.timestamp_osm_base).toISOString() : null };
}

export async function fetchOSMPublicVenues(fetchImpl = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let last;
  for (let i = 0; i < endpoints.length; i++) {
    try {
      const response = await fetchImpl(endpoints[i], { method: 'POST', body: new URLSearchParams({ data: OSM_QUERY }),
        signal: AbortSignal.timeout(120000), headers: { Accept: 'application/json', 'User-Agent': 'HeatSafeKL-FYP-OSMSync/2.0' } });
      if (!response.ok) {
        const retryAfter = response.headers?.get?.('retry-after');
        const requested = /^\d+$/.test(retryAfter || '') ? Number(retryAfter) * 1000 : Date.parse(retryAfter || '') - Date.now();
        throw Object.assign(new Error(`Overpass returned HTTP ${response.status}`), {
          retryDelay: Math.max([406, 429].includes(response.status) ? 30000 : 8000, Number.isFinite(requested) ? requested : 0) });
      }
      const text = await response.text();
      if (text.length > 10 * 1024 * 1024) throw new Error('Overpass response exceeded 10 MB');
      return normaliseOSM(JSON.parse(text));
    } catch (cause) {
      last = cause;
      console.warn(`OSM download ${i + 1}/${endpoints.length} failed: ${cause.message}${cause.cause?.code ? ' (' + cause.cause.code + ')' : ''}`);
      if (cause.retryDelay > 120000) break; // Do not retry earlier than a long provider-requested wait.
      if (i + 1 < endpoints.length) await sleep(cause.retryDelay || 8000);
    }
  }
  throw fail(`OSM synchronisation could not retrieve a complete KL public-venue result: ${last?.message}. Existing centres were kept.`);
}

function samePlace(a, b) {
  const types = [a.venue_type, b.venue_type];
  const maxDistance = types.some(type => FOOD.includes(type) || ['retail', 'public_service'].includes(type)) ? 100
    : types.includes('mall') ? 600 : 250;
  if (!insideKL(b.latitude, b.longitude) || distance(a, b) > maxDistance) return false;
  if (a.wikidata && b.wikidata === a.wikidata) return true;
  const keys = new Set([b.name, ...(b.aliases || [])].map(nameKey).filter(key => key.length >= 4));
  return [a.name, ...(a.aliases || [])].map(nameKey).some(key => key.length >= 4 && keys.has(key));
}

// Plan first so dry-run uses the same deduplication rules without writing rows.
export function planCentreSync(download, centreRows, sourceRows) {
  const centres = centreRows.map(c => ({ ...c })), sources = sourceRows.map(s => ({ ...s }));
  const byId = new Map(sources.map(s => [s.external_id, s]));
  const items = [], summary = { fetched: download.venues.length, skipped: download.skipped,
    new_centres: 0, linked_existing: 0, duplicate_features: 0, changed: 0, unchanged: 0, missing: 0,
    suppressed: 0, ambiguous: 0, excluded: download.excluded || {},
    tag_supported: download.venues.filter(v => v.snapshot.qualification === 'tag_supported').length,
    needs_checks: download.venues.filter(v => v.snapshot.qualification !== 'tag_supported').length,
    categories: download.venues.reduce((out, v) => { const type = v.snapshot.venue_type_label || 'Unclassified'; out[type] = (out[type] || 0) + 1; return out; }, {}),
    warnings: [...download.warnings] };
  for (const venue of download.venues) {
    let source = byId.get(venue.external_id), target = source?.centre_id, create = false;
    if (!source) {
      const matchingSources = sources.filter(s => samePlace(venue.snapshot, s.snapshot));
      const candidates = [...new Set([...matchingSources.map(s => s.centre_id), ...centres.filter(c => samePlace(venue.snapshot, c)).map(c => c.id)])];
      if (candidates.length > 1) {
        summary.ambiguous++; summary.warnings.push(`${venue.external_id}: multiple existing centres match; resolve the duplicate centres before importing`); continue;
      }
      if (candidates.length === 1) {
        target = candidates[0];
        if (target == null) summary.suppressed++;
        else if (matchingSources.length) summary.duplicate_features++; else summary.linked_existing++;
      } else {
        target = `new:${venue.external_id}`; create = true; summary.new_centres++;
        centres.push({ id: target, ...venue.snapshot });
      }
      source = { external_id: venue.external_id, centre_id: target, imported: create || matchingSources.some(s => s.imported),
        snapshot: venue.snapshot, snapshot_hash: venue.hash, needs_review: create, missing_since: null };
      sources.push(source); byId.set(venue.external_id, source);
    } else if (target == null) summary.suppressed++;
    else if (source.snapshot_hash !== venue.hash || source.missing_since) summary.changed++;
    else summary.unchanged++;
    const changed = source.snapshot_hash !== venue.hash || Boolean(source.missing_since);
    items.push({ venue, source, target, create, needs_review: Boolean(source.needs_review || changed) });
  }
  const seen = new Set(download.venues.map(v => v.external_id));
  summary.missing = sourceRows.filter(s => s.centre_id != null && !seen.has(s.external_id) && !s.missing_since).length;
  summary.warnings = summary.warnings.slice(0, 20);
  return { items, summary, seen: [...seen] };
}

// Only the existing authenticated inspection route can apply proposed OSM edits.
export async function applyOSMInspectionReview(db, centre, body, outcome, userId) {
  const sources = (await db.query('SELECT external_id,snapshot_hash,snapshot FROM centre_sync_sources WHERE centre_id=$1 FOR UPDATE', [centre.id])).rows;
  if (!sources.length || outcome === 'pending') return null;
  let versions;
  try { versions = JSON.parse(body.osmSourceVersions || '{}'); } catch { throw fail('Reopen the inspection to load the latest OSM information.', 409); }
  if (!versions || typeof versions !== 'object' || Array.isArray(versions) || Object.keys(versions).length !== sources.length ||
      sources.some(source => versions[source.external_id] !== source.snapshot_hash))
    throw fail('OSM information changed while this inspection was open. Reopen the centre and review the latest details.', 409);
  let changes = null;
  if (outcome === 'verified') {
    if (body.osmConfirmed !== 'true' && body.osmConfirmed !== true)
      throw fail('Confirm the address, map pin, hours, indoor cooling and public access before publishing an OSM discovery.', 400);
    // The inspection route has already enforced a current AI pass. A review
    // cannot silently change the profile that passed that evidence check.
    for (const [field,key] of Object.entries({osmName:'name',osmAddress:'address',osmHours:'operating_hours',osmStatus:'status',osmAccessPolicy:'access_policy'}))
      if(String(body[field]||'').trim()!==String(centre[key]||'').trim())throw fail('Save these venue details and run AI verification again before approval.',409);
    const required = (value, max, label, min = 1) => {
      const text = clean(value, max + 1);
      if (text.length < min || text.length > max) throw fail(`Enter ${label} (${min}–${max} characters).`, 400);
      return text;
    };
    const name = required(body.osmName, 180, 'the venue name');
    const address = required(body.osmAddress, 1500, 'the confirmed address', 10);
    const hours = required(body.osmHours, 180, 'the confirmed opening hours', 3);
    if (address === MISSING_ADDRESS || hours === MISSING_HOURS)
      throw fail('Replace the missing OSM address and opening hours with information you have checked.', 400);
    const contact = clean(body.osmContact, 101), notes = clean(body.osmAccessNotes, 501);
    if (contact.length > 100 || notes.length > 500) throw fail('Contact must be at most 100 characters and visiting notes at most 500.', 400);
    if (!['open', 'temporarily_closed', 'maintenance', 'unavailable'].includes(body.osmStatus)) throw fail('Choose the checked operational status.', 400);
    if (!['no_purchase', 'purchase_required'].includes(body.osmAccessPolicy)) throw fail('Confirm whether a purchase is needed before publishing.', 400);
    await db.query(`UPDATE cooling_centres SET name=$1,address=$2,operating_hours=$3,contact=$4,status=$5,access_policy=$6,access_notes=$7,updated_at=NOW() WHERE id=$8`,
      [name, address, hours, contactValue(contact), body.osmStatus, body.osmAccessPolicy, notes, centre.id]);
    changes = { name, address, operating_hours: hours, status: body.osmStatus, access_policy: body.osmAccessPolicy,
      air_conditioning_confirmed: true, free_public_entry_confirmed: true, outside_mall_confirmed: [true, 'true'].includes(body.osmOutsideMallConfirmed) };
  }
  await db.query(`UPDATE centre_sync_sources SET needs_review=FALSE,reviewed_at=NOW(),reviewed_by=$2,
    confirmed_air_conditioning=$3::boolean,confirmed_free_public_entry=$3::boolean,confirmed_outside_mall=$4 WHERE centre_id=$1`,
    [centre.id, userId, outcome === 'verified', outcome === 'verified' && [true, 'true'].includes(body.osmOutsideMallConfirmed)]);
  return { outcome, sources: sources.map(source => source.external_id), confirmed_details: changes };
}

export function createCentreSyncService({ db = pool, fetchImpl = fetch, now = () => new Date(), sleep } = {}) {
  async function status() {
    try {
      const jobs = (await db.query('SELECT id,started_at,finished_at,status,source_data_at,summary,error FROM centre_sync_jobs ORDER BY id DESC LIMIT 5')).rows;
      const counts = (await db.query(`SELECT (SELECT COUNT(*)::int FROM centre_sync_sources WHERE centre_id IS NOT NULL) source_features,
        COUNT(*)::int linked_centres,COUNT(*) FILTER(WHERE e.needs_review OR(c.verification_status='verified' AND e.requires_confirmation))::int awaiting_review,
        COUNT(*) FILTER(WHERE e.missing)::int missing FROM centre_sync_eligibility e JOIN cooling_centres c ON c.id=e.centre_id`)).rows[0];
      return { ready: true, jobs, counts, category: 'Kuala Lumpur public indoor venues', schedule: 'Weekly discovery; source queue runs automatically while the API is on, or hourly through the optional cloud workflow' };
    } catch (cause) {
      if (['42P01', '42703'].includes(cause.code)) return { ready: false, jobs: [], counts: {}, message: 'Run server/sql/centre-sync.sql in Neon, then restart the API.' };
      throw cause;
    }
  }
  async function run({ dryRun = false, actor = null } = {}) {
    const connection = await db.connect(); let locked = false, job, inTransaction = false;
    try {
      if (!dryRun) {
        locked = (await connection.query("SELECT pg_try_advisory_lock(hashtext('heatsafe-osm-centres')) AS acquired")).rows[0].acquired;
        if (!locked) throw fail('Another OSM synchronisation is running. Check its status shortly.', 409);
        await connection.query("UPDATE centre_sync_jobs SET status='failed',finished_at=NOW(),error='The previous sync stopped before completion' WHERE status='running'");
        job = (await connection.query('INSERT INTO centre_sync_jobs(started_by) VALUES($1) RETURNING id', [actor?.id || null])).rows[0].id;
      }
      const download = await fetchOSMPublicVenues(fetchImpl, sleep);
      await connection.query(dryRun ? 'BEGIN READ ONLY' : 'BEGIN'); inTransaction = true;
      const centres = (await connection.query(`SELECT id,name,latitude,longitude FROM cooling_centres${dryRun ? '' : ' FOR UPDATE'}`)).rows;
      const sources = (await connection.query(`SELECT * FROM centre_sync_sources${dryRun ? '' : ' FOR UPDATE'}`)).rows;
      const plan = planCentreSync(download, centres, sources), clock = now();
      if (dryRun) {
        await connection.query('ROLLBACK'); inTransaction = false;
        return { dry_run: true, database_written: false, ...plan.summary,
          preview: plan.items.slice(0, 100).map(p => ({ name: p.venue.snapshot.name, external_id: p.venue.external_id, action: p.create ? 'create_pending' : p.target == null ? 'keep_deleted' : p.needs_review ? 'review_source' : 'link_or_keep', centre_id: String(p.target).startsWith('new:') ? null : p.target })) };
      }
      const created = new Map();
      for (const item of plan.items) {
        const { venue, source } = item; let centreId = item.target;
        if (item.create) {
          const v = venue.snapshot;
          centreId = (await connection.query(`INSERT INTO cooling_centres(name,address,area,latitude,longitude,operating_hours,contact,facilities,status,verified,verification_status,access_policy)
            VALUES($1,$2,'Kuala Lumpur',$3,$4,$5,$6,'{}','unavailable',FALSE,'pending',$7) RETURNING id`,
          [v.name, v.address || MISSING_ADDRESS, v.latitude, v.longitude, v.operating_hours || MISSING_HOURS, contactValue(v.contact), v.purchase_hint==='purchase_required'?'purchase_required':'no_purchase'])).rows[0].id;
          created.set(item.target, centreId);
        } else if (created.has(centreId)) centreId = created.get(centreId);
        await connection.query(`INSERT INTO centre_sync_sources(external_id,centre_id,imported,snapshot,snapshot_hash,needs_review,first_seen_at,last_seen_at,changed_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$7,$7) ON CONFLICT(external_id) DO UPDATE SET
          snapshot=EXCLUDED.snapshot,snapshot_hash=EXCLUDED.snapshot_hash,needs_review=EXCLUDED.needs_review,
          last_seen_at=EXCLUDED.last_seen_at,missing_since=NULL,
          changed_at=CASE WHEN centre_sync_sources.snapshot_hash<>EXCLUDED.snapshot_hash OR centre_sync_sources.missing_since IS NOT NULL THEN EXCLUDED.changed_at ELSE centre_sync_sources.changed_at END`,
        [venue.external_id, centreId, source.imported, JSON.stringify(venue.snapshot), venue.hash, item.needs_review, clock]);
      }
      await connection.query(`UPDATE centre_sync_sources SET missing_since=$2,needs_review=TRUE
        WHERE centre_id IS NOT NULL AND NOT(external_id=ANY($1::text[])) AND missing_since IS NULL`, [plan.seen, clock]);
      const summary = { job_id: job, database_written: true, ...plan.summary, source_data_at: download.source_data_at };
      await connection.query("UPDATE centre_sync_jobs SET status='success',finished_at=NOW(),source_data_at=$1,summary=$2 WHERE id=$3", [download.source_data_at, JSON.stringify(summary), job]);
      await connection.query(`INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,summary,details)
        VALUES($1,$2,'Synchronised OSM venues','Centre Verification',$3,$4)`, [actor?.id || null, actor?.fullName || 'OSM synchronisation',
        `OSM sync: ${summary.new_centres} new pending centres, ${summary.changed} source updates, ${summary.missing} missing features`, JSON.stringify(summary)]);
      await connection.query('COMMIT'); inTransaction = false;
      return summary;
    } catch (cause) {
      if (inTransaction) await connection.query('ROLLBACK').catch(() => {});
      if (job) await connection.query("UPDATE centre_sync_jobs SET status='failed',finished_at=NOW(),error=$1 WHERE id=$2", [String(cause.message).slice(0, 1600), job]).catch(() => {});
      if (['42P01', '42703'].includes(cause.code)) throw fail('Run server/sql/centre-sync.sql in Neon before synchronising.');
      throw cause.status ? cause : fail(cause.message);
    } finally {
      if (locked) await connection.query("SELECT pg_advisory_unlock(hashtext('heatsafe-osm-centres'))").catch(() => {});
      connection.release();
    }
  }
  return { status, run };
}

export function registerCentreSyncRoutes(app, { auth, admin, ar, service = createCentreSyncService() }) {
  const limit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 3, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Please allow the OSM service time to recover. Try synchronising again in 15 minutes.' } });
  app.get('/api/admin/centre-sync', auth, admin, ar(async (_req, res) => res.json(await service.status())));
  app.post('/api/admin/centre-sync', auth, admin, limit, ar(async (req, res) => {
    if (req.body?.dryRun !== undefined && typeof req.body.dryRun !== 'boolean')
      return res.status(400).json({ error: 'dryRun must be a JSON boolean.' });
    const result = await service.run({ dryRun: req.body?.dryRun === true, actor: req.session.user });
    res.json(result);
  }));
}

const here = path.dirname(fileURLToPath(import.meta.url));
async function main() {
  try {
    if (process.argv[2] === 'migrate') {
      await pool.query(await fs.readFile(path.resolve(here, '../sql/centre-sync.sql'), 'utf8'));
      console.log('OSM centre synchronisation database upgrade complete.');
    } else if (process.argv[2] === 'run') {
      console.log(JSON.stringify(await createCentreSyncService().run({ dryRun: process.argv.includes('--dry-run') }), null, 2));
    } else throw new Error('Usage: node src/centreSync.js migrate|run [--dry-run]');
  } finally { await pool.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  main().catch(cause => { console.error(cause.message); process.exitCode = 1; });
