import CentreCover from '../../components/CentreCover.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Search, LocateFixed, ArrowLeft, Heart, MapPin, Clock3, Phone, CheckCircle2, ChevronLeft, ChevronRight, Maximize2, Navigation } from 'lucide-react';
import CentreLocationMap from '../../components/CentreLocationMap.jsx';
import CoolingCentresDirectoryMap from '../../components/CoolingCentresDirectoryMap.jsx';
import CentreGallery from '../../components/CentreGallery.jsx';
import { centrePhotos } from '../../lib/centrePhotos.js';
import { isPublishedCentre } from '../../lib/centreVisibility.js';
import { Empty, CENTRE_ACCESS, CentreAccessBadge, CentreVisitInfo, centreAccessPolicy } from '../../components/Shared.jsx';
import { asset } from '../../lib/api.js';

// Haversine formula to calculate straight-line distance in kilometers
function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return R * c;
}

function CompactGallery({ centre }) {
 const photos=centrePhotos(centre), [index,setIndex]=useState(0), dialog=React.useRef(null);
 const current=Math.min(index,Math.max(0,photos.length-1));
 return <div className="cc-compact-gallery"><div className="cc-main-photo">
 <button className="cc-photo-open" type="button" disabled={!photos.length} onClick={()=>dialog.current.showModal()} aria-label="View photos"><CentreCover key={photos[current]||centre.id} src={photos[current]?asset(photos[current]):null}/>{photos.length>0&&<span className="cc-expand"><Maximize2 size={14}/> View photo{photos.length>1?'s':''}</span>}</button>
 {photos.length>1&&<><button className="cc-arrow prev" type="button" aria-label="Previous photo" onClick={()=>setIndex((current+photos.length-1)%photos.length)}><ChevronLeft/></button><button className="cc-arrow next" type="button" aria-label="Next photo" onClick={()=>setIndex((current+1)%photos.length)}><ChevronRight/></button></>}
 </div>{photos.length>1&&<div className="cc-thumbs">{photos.map((photo,i)=><button type="button" key={i} aria-label={`Photo ${i+1}`} aria-pressed={current===i} onClick={()=>setIndex(i)}><CentreCover src={asset(photo)}/></button>)}</div>}
 <dialog ref={dialog} className="cc-gallery-dialog"><div className="cc-dialog-bar"><strong>{centre.name}</strong><button type="button" onClick={()=>dialog.current.close()}>Close ×</button></div><CentreGallery photos={photos} name={centre.name} credits={centre.ai_photos}/></dialog></div>;
}

function DetailRow({ icon: Icon, label, children }) {
  return (
    <div className="centre-detail-row">
      <span className="centre-detail-icon"><Icon size={16} /></span>
      <div>
        <small>{label}</small>
        <div>{children || 'Not provided'}</div>
      </div>
    </div>
  );
}

function CentreTile({ centre, onOpen, distance, saved, onToggleSaved }) {
  const cover = centrePhotos(centre)[0];

  return (
    <div className="centre-tile-wrap">
    <button
      type="button"
      className="centre-tile cc-card"
      onClick={() => onOpen(centre)}
      aria-label={`${centre.name}. ${CENTRE_ACCESS[centreAccessPolicy(centre)].label}. Address: ${centre.address}`}
      title={`${centre.name}\n${CENTRE_ACCESS[centreAccessPolicy(centre)].label}\n${centre.address}`}
    >
      <div className="centre-tile-photo">
        <CentreCover key={cover || centre.id} src={cover ? asset(cover) : null}/>
      </div>
      <div className="centre-tile-caption">
        <h3>{centre.name}</h3>
        <div className="centre-tile-access cc-card-meta"><CentreAccessBadge centre={centre} />
          {Number.isFinite(distance) && <span className="cc-distance-inline" title="Approximate straight-line distance from your location"><Navigation size={12} aria-hidden="true"/> {distance.toFixed(1)} km</span>}
        </div>
        <div className="centre-tile-address">
          <span className="centre-tile-location-icon" aria-hidden="true">
            <MapPin size={18} />
          </span>
          <div className="centre-tile-address-copy">
            <p>{centre.address}</p>
          </div>
        </div>
        <span className="cc-details-link">View details <ArrowUpRight size={15}/></span>
      </div>
    </button>
    <button
      type="button"
      className={'centre-fav' + (saved ? ' is-saved' : '')}
      aria-pressed={saved}
      aria-label={saved ? `Remove ${centre.name} from saved places` : `Save ${centre.name}`}
      title={saved ? 'Remove from saved places' : 'Save this place'}
      onClick={() => onToggleSaved(centre)}
    >
      <Heart size={18} fill={saved ? 'currentColor' : 'none'} />
    </button>
    </div>
  );
}

const NEARBY_COUNT = 5; // how many nearest centres the map zooms to

export default function UserCoolingCentres({
  page, userCoords, locate, locating = false, locationError, centres = [], loaded = true,
  favIds = [], onToggleFavourite, signedIn = false, onSignIn,
}) {
  const [search, setSearch] = useState('');
  const [accessFilter, setAccessFilter] = useState('all');
  const [sortNearest, setSortNearest] = useState(true);
  const [favOnly, setFavOnly] = useState(false);
  const [needSignIn, setNeedSignIn] = useState(false);
  const [selectedId, setSelectedId] = useState(() =>
    location.hash.match(/^#\/centres\/(\d+)$/)?.[1] || null
  );

  useEffect(() => {
    const sync = () => setSelectedId(location.hash.match(/^#\/centres\/(\d+)$/)?.[1] || null);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const selectedCentre = centres.find(centre =>
    String(centre.id) === String(selectedId) && isPublishedCentre(centre)
  );

  function openCentre(centre) {
    if (!location.hash.startsWith('#/centres')) {
      history.replaceState(null, '', location.pathname + location.search + '#/centres');
    }
    location.hash = '/centres/' + centre.id;
    setSelectedId(String(centre.id));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function closeDetails() {
    history.replaceState(null, '', location.pathname + location.search + '#/centres');
    setSelectedId(null);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const isSaved = centre => favIds.includes(String(centre.id));

  function toggleSaved(centre) {
    if (!signedIn) {
      setNeedSignIn(true);
      return;
    }
    onToggleFavourite?.(centre.id);
  }

  // Locating always re-enables nearest sorting so the user sees results immediately
  function handleLocate() {
    setSortNearest(true);
    locate?.();
  }

  const validCoordinate = value => value != null && String(value).trim() !== '' && Number.isFinite(Number(value));
  const userLat = userCoords?.latitude ?? userCoords?.lat;
  const userLon = userCoords?.longitude ?? userCoords?.lng ?? userCoords?.lon;
  const hasUserLocation = validCoordinate(userLat) && validCoordinate(userLon) && Math.abs(Number(userLat)) <= 90 && Math.abs(Number(userLon)) <= 180;
  const matchingCentres = useMemo(() => centres
    .filter(centre => isPublishedCentre(centre) &&
      (!favOnly || favIds.includes(String(centre.id))) &&
      `${centre.name} ${centre.address}`.toLowerCase().includes(search.toLowerCase()))
    .map(centre => {
      const coordinates = [userLat, userLon, centre.latitude ?? centre.lat, centre.longitude ?? centre.lng ?? centre.lon];
      const hasCoordinates = coordinates.every(value =>
        value != null && String(value).trim() !== '' && Number.isFinite(Number(value))) && Math.abs(Number(coordinates[2])) <= 90 && Math.abs(Number(coordinates[3])) <= 180;
      return {
        ...centre,
        distance: hasUserLocation && hasCoordinates ? getDistanceKm(...coordinates.map(Number)) : null,
      };
    })
    .sort((a, b) => {
      if (!hasUserLocation || !sortNearest) return 0;
      if (a.distance == null && b.distance == null) return 0;
      if (a.distance == null) return 1;
      if (b.distance == null) return -1;
      return a.distance - b.distance;
    }),
  [centres, search, userLat, userLon, hasUserLocation, sortNearest, favOnly, favIds]);
  const filteredCentres = useMemo(() => matchingCentres.filter(centre =>
    accessFilter === 'all' || centreAccessPolicy(centre) === accessFilter), [matchingCentres, accessFilter]);

  if (page !== 'centres') return null;

  if (selectedId) {
    if (!loaded) return <div className="panel" role="status">Loading cooling centre…</div>;
    if (!selectedCentre) return (
      <section className="panel user-centres-page">
        <button type="button" className="cc-back" onClick={closeDetails}>
          <ArrowLeft size={15} />Back to cooling centres
        </button>
        <Empty title="Centre unavailable" text="This centre may have been removed or is not currently published." />
      </section>
    );
    return (
      <section className="centre-details-page user-centres-page cc-detail">
        <div className="centre-details-toolbar">
          <button type="button" className="cc-back" onClick={closeDetails}>
            <ArrowLeft size={15} />Back to cooling centres
          </button>
        </div>
        <header className="centre-details-title">
          <div className="cc-detail-heading">
          
          <h2>{selectedCentre.name}</h2>
          <div className="centre-modal-badges">
            <CentreAccessBadge centre={selectedCentre} />
            <span className="centre-verified"><CheckCircle2 size={14} />AI verification passed</span>
          </div></div>
            {signedIn ? (
              <button
                type="button"
                className={'btn secondary small centre-fav-inline' + (isSaved(selectedCentre) ? ' is-saved' : '')}
                aria-pressed={isSaved(selectedCentre)}
                onClick={() => toggleSaved(selectedCentre)}
              >
                <Heart size={14} fill={isSaved(selectedCentre) ? 'currentColor' : 'none'} />
                {isSaved(selectedCentre) ? 'Saved' : 'Save place'}
              </button>
            ) : (
              <button type="button" className="btn secondary small centre-fav-inline" onClick={() => onSignIn?.()}>
                <Heart size={14} />Sign in to save
              </button>
            )}
        </header>
        <div className="centre-details-layout">
          <div className="cc-photo"><CompactGallery key={selectedCentre.id} centre={selectedCentre}/></div>
          <section className="panel centre-details-info">
            <h3>Plan your visit</h3>
                <div className="centre-detail-grid">
              <DetailRow icon={Clock3} label="Operating hours">{selectedCentre.operating_hours}</DetailRow>
              <DetailRow icon={Phone} label="Contact">{selectedCentre.contact || 'Not available'}</DetailRow>
              <DetailRow icon={MapPin} label="Address">{selectedCentre.address}</DetailRow>
            </div>

          <a className="cc-directions" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selectedCentre.address || selectedCentre.name)}&travelmode=walking`}><Navigation size={16}/> Get walking directions <ArrowUpRight size={14}/></a>
          </section>
        </div>
        <div className="cc-visit"><CentreVisitInfo centre={selectedCentre}/></div>
        <div id="cc-location-map"><CentreLocationMap centre={selectedCentre} /></div>
      </section>
    );
  }

  return (
    <div className="user-centres-page cc-directory">
      <section className="cc-controls">
      <div className="cc-explorer-intro"><div><small>EXPLORE KUALA LUMPUR</small><h2>Find your cool spot.</h2><p>Discover comfortable places to escape the heat.</p></div><MapPin size={38} strokeWidth={1.4}/></div>
      <div className="toolbar">
        <div className="search">
          <Search size={16} />
          <input value={search} onChange={event => setSearch(event.target.value)} aria-label="Search cooling centres" placeholder="Search centre or address…" />
        </div>
        <button
          type="button"
          className="cc-locate"
          onClick={handleLocate}
          disabled={locating}
        >
          <LocateFixed size={16} />
          {locating ? 'Locating…' : hasUserLocation ? 'Update my location' : 'Locate me'}
        </button>

      </div>
      <div className="cc-filters" role="group" aria-label="Purchase preference">
        {['all', 'no_purchase', 'purchase_required'].map(key => (
          <button key={key} type="button" className={'cc-filter ' + key} aria-pressed={accessFilter === key} onClick={() => setAccessFilter(key)}>
            {key === 'all' ? 'All places' : CENTRE_ACCESS[key].label}
            <span>{key === 'all' ? matchingCentres.length : matchingCentres.filter(c => centreAccessPolicy(c) === key).length}</span>
          </button>
        ))}
      </div>
      </section>
      {locationError && <div className="notice" role="alert">{locationError}</div>}
      {needSignIn && !signedIn && (
        <div className="centre-signin-hint" role="status">
          <span>Sign in to save places and find them again easily.</span>
          <div>
            <button type="button" className="btn primary small" onClick={() => onSignIn?.()}>Sign in</button>
            <button type="button" className="btn secondary small" onClick={() => setNeedSignIn(false)}>Not now</button>
          </div>
        </div>
      )}
      <div className="cc-explorer-layout">
      <section className="cc-results">
      <div className="cc-list-heading"><h2>Cooling centres</h2>
        {signedIn && <div className="cc-list-tabs" role="group" aria-label="Cooling centre collection">
          <button type="button" aria-pressed={!favOnly} onClick={() => setFavOnly(false)}>All ({centres.filter(isPublishedCentre).length})</button>
          <button type="button" aria-pressed={favOnly} onClick={() => setFavOnly(true)}><Heart size={15} fill={favOnly ? 'currentColor' : 'none'}/> Saved ({centres.filter(c => isPublishedCentre(c) && isSaved(c)).length})</button>
        </div>}
        <p>{filteredCentres.length} {favOnly ? 'saved locations' : 'matching locations'}{hasUserLocation && filteredCentres.some(c => Number.isFinite(c.distance)) ? ' · Nearest first' : ''}</p>
        {!hasUserLocation ? <p className="cc-distance-hint"><LocateFixed size={13}/> {locating ? 'Finding your location…' : 'Tap Locate me to see distances.'}</p> : <p className="cc-distance-hint">{filteredCentres.some(c => Number.isFinite(c.distance)) ? 'Distances are approximate, straight-line distances.' : 'Distance unavailable for these locations.'}</p>}
      </div>
      <div className="centre-tiles">
        {filteredCentres.map(centre => (
          <CentreTile
            key={centre.id}
            centre={centre}
            distance={centre.distance}
            onOpen={openCentre}
            saved={isSaved(centre)}
            onToggleSaved={toggleSaved}
          />
        ))}
      </div>

      {!filteredCentres.length && (favOnly ? (
        <Empty title="No saved places" text="Tap the heart on a cooling centre to save it, or turn off the Saved filter." />
      ) : (
        <Empty title={accessFilter !== 'all' || search.trim() ? 'No matching cooling centres' : 'No cooling centres listed'} text={accessFilter !== 'all' || search.trim() ? 'Try another search or purchase preference.' : 'No verified cooling-centre locations have been published. Check official local guidance for current assistance.'} />
      ))}
      </section>
      <div className="cc-map">
      <CoolingCentresDirectoryMap
        centres={filteredCentres}
        location={userCoords}
        onOpen={openCentre}
        nearbyCount={userCoords && sortNearest ? NEARBY_COUNT : 0}
      />
      </div>
      </div>
    </div>
  );
}
