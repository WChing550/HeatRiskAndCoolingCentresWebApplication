import Pagination from '../../components/Pagination.jsx';
import CentreCover from '../../components/CentreCover.jsx';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Building2, Search, LocateFixed, ArrowLeft, Heart, MapPin, Clock3, Phone, CheckCircle2 } from 'lucide-react';
import CentreLocationMap from '../../components/CentreLocationMap.jsx';
import CoolingCentresDirectoryMap from '../../components/CoolingCentresDirectoryMap.jsx';
import CentreGallery from '../../components/CentreGallery.jsx';
import { centrePhotos } from '../../lib/centrePhotos.js';
import { isPublishedCentre } from '../../lib/centreVisibility.js';
import { Empty, CENTRE_ACCESS, CentreAccessBadge, CentreAccessFilters, CentreVisitInfo, centreAccessPolicy } from '../../components/Shared.jsx';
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
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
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
  const tile = useRef(null);
  const address = useRef(null);

  useLayoutEffect(() => {
    if (!tile.current || !address.current) return;

    const measure = () => {
      if (!tile.current || !address.current) return;
      const height = Math.ceil(address.current.getBoundingClientRect().height);
      tile.current.style.setProperty('--centre-address-height', `${height}px`);
    };

    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(address.current);
    window.addEventListener('resize', measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [centre.address]);

  const cover = centrePhotos(centre)[0];

  return (
    <div className="centre-tile-wrap">
    <button
      ref={tile}
      type="button"
      className="centre-tile centre-tile--reveal"
      onClick={() => onOpen(centre)}
      aria-label={`${centre.name}. ${CENTRE_ACCESS[centreAccessPolicy(centre)].label}. Address: ${centre.address}`}
      title={`${centre.name}\n${CENTRE_ACCESS[centreAccessPolicy(centre)].label}\n${centre.address}`}
    >
      <div className="centre-tile-photo">
        <CentreCover key={cover || centre.id} src={cover ? asset(cover) : null}/>
        {distance != null && (
          <span className="centre-distance">
            {distance.toFixed(1)} km
          </span>
        )}
      </div>
      <div className="centre-tile-caption">
        <h3>{centre.name}</h3>
        <div className="centre-tile-access"><CentreAccessBadge centre={centre} /></div>
        <div ref={address} className="centre-tile-address">
          <span className="centre-tile-location-icon" aria-hidden="true">
            <MapPin size={18} />
          </span>
          <div className="centre-tile-address-copy">
            <p>{centre.address}</p>
          </div>
        </div>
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
  const [listPage, setListPage] = useState(1);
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

  const matchingCentres = useMemo(() => centres
    .filter(centre => isPublishedCentre(centre) &&
      (!favOnly || favIds.includes(String(centre.id))) &&
      `${centre.name} ${centre.address}`.toLowerCase().includes(search.toLowerCase()))
    .map(centre => {
      const coordinates = [userCoords?.latitude, userCoords?.longitude, centre.latitude, centre.longitude];
      const hasCoordinates = coordinates.every(value =>
        value != null && String(value).trim() !== '' && Number.isFinite(Number(value)));
      return {
        ...centre,
        distance: hasCoordinates ? getDistanceKm(...coordinates.map(Number)) : null,
      };
    })
    .sort((a, b) => {
      if (!userCoords || !sortNearest) return 0;
      if (a.distance == null) return 1;
      if (b.distance == null) return -1;
      return a.distance - b.distance;
    }),
  [centres, search, userCoords, sortNearest, favOnly, favIds]);
  const filteredCentres = useMemo(() => matchingCentres.filter(centre =>
    accessFilter === 'all' || centreAccessPolicy(centre) === accessFilter), [matchingCentres, accessFilter]);

  const currentPage = Math.min(listPage, Math.max(1, Math.ceil(filteredCentres.length / 8)));
  useEffect(() => { setListPage(1); }, [search, accessFilter, favOnly, userCoords, sortNearest]);
  useEffect(() => { if (listPage !== currentPage) setListPage(currentPage); }, [listPage, currentPage]);
  if (page !== 'centres') return null;

  if (selectedId) {
    if (!loaded) return <div className="panel" role="status">Loading cooling centre…</div>;
    if (!selectedCentre) return (
      <section className="panel user-centres-page">
        <button type="button" className="btn secondary" onClick={closeDetails}>
          <ArrowLeft size={15} />Back to cooling centres
        </button>
        <Empty title="Centre unavailable" text="This centre may have been removed or is not currently published." />
      </section>
    );
    return (
      <section className="centre-details-page user-centres-page">
        <div className="centre-details-toolbar">
          <button type="button" className="btn secondary" onClick={closeDetails}>
            <ArrowLeft size={15} />Back to cooling centres
          </button>
        </div>
        <header className="centre-details-title">
          <small className="eyebrow">COOLING CENTRE DETAILS</small>
          <h2>{selectedCentre.name}</h2>
          <div className="centre-modal-badges">
            <span className="centre-verified"><CheckCircle2 size={14} />AI verification passed</span>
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
          </div>
        </header>
        <div className="centre-details-layout">
          <CentreGallery key={selectedCentre.id} photos={centrePhotos(selectedCentre)} name={selectedCentre.name} credits={selectedCentre.ai_photos} />
          <section className="panel centre-details-info">
            <h3>About this cooling centre</h3>
            <CentreVisitInfo centre={selectedCentre} />
            <div className="centre-detail-grid">
              <DetailRow icon={MapPin} label="Address">{selectedCentre.address}</DetailRow>
              <DetailRow icon={Clock3} label="Operating hours">{selectedCentre.operating_hours}</DetailRow>
              <DetailRow icon={Phone} label="Contact">{selectedCentre.contact || 'Not available'}</DetailRow>
            </div>

          </section>
        </div>
        <CentreLocationMap centre={selectedCentre} />
      </section>
    );
  }

  return (
    <div className="user-centres-page">
      <div className="toolbar">
        <div className="search">
          <Search size={16} />
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search centre or address…" />
        </div>
        <button
          type="button"
          className={`btn ${userCoords ? 'primary' : 'secondary'}`}
          onClick={handleLocate}
          disabled={locating}
        >
          <LocateFixed size={16} />
          {locating ? 'Locating…' : userCoords ? 'Update my location' : 'Locate me'}
        </button>

        {signedIn && (
          <button
            type="button"
            className={`btn ${favOnly ? 'primary' : 'secondary'}`}
            aria-pressed={favOnly}
            onClick={() => setFavOnly(value => !value)}
          >
            <Heart size={16} fill={favOnly ? 'currentColor' : 'none'} />Saved ({favIds.length})
          </button>
        )}
        <small>{filteredCentres.length} locations</small>
      </div>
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
      <CentreAccessFilters centres={matchingCentres} value={accessFilter} onChange={setAccessFilter} />
      <CoolingCentresDirectoryMap
        centres={filteredCentres}
        location={userCoords}
        onOpen={openCentre}
        nearbyCount={userCoords && sortNearest ? NEARBY_COUNT : 0}
      />
      <div className="centre-tiles">
        {filteredCentres.slice((currentPage-1)*8,currentPage*8).map(centre => (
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
      <Pagination page={currentPage} total={filteredCentres.length} size={8} onChange={setListPage} label="locations"/>
      {!filteredCentres.length && (favOnly ? (
        <Empty title="No saved places" text="Tap the heart on a cooling centre to save it, or turn off the Saved filter." />
      ) : (
        <Empty title={accessFilter !== 'all' || search.trim() ? 'No matching cooling centres' : 'No cooling centres listed'} text={accessFilter !== 'all' || search.trim() ? 'Try another search or purchase preference.' : 'No verified cooling-centre locations have been published. Check official local guidance for current assistance.'} />
      ))}
    </div>
  );
}
