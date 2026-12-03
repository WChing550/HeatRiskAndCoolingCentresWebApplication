import React, { useState, useEffect, useRef } from 'react';
import {
  LocateFixed, MapPin, FileText, Camera, ShieldCheck, Send,
  ImagePlus,
  X,
  Mic,
  Square,
  Sparkles,
  LoaderCircle, CircleHelp, CircleAlert, CheckCircle
} from 'lucide-react';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import '../../submit-report.css';
import { api } from '../../lib/api.js';

const EMPTY_REPORT = {
  category: '',
  description: '',
  location: '',
  area: '',
  latitude: '',
  longitude: '',
  locationProof: '',
  locationFallbackProof: '',
  location_unverified: false
};

const CATEGORIES = [
  'Unsafe heat conditions',
  'Cooling centre issue',
];

const REPORT_AREAS = [
  "Bangsar",
  "Brickfields",
  "Bukit Bintang",
  "Bukit Jalil",
  "Cheras",
  "Chow Kit",
  "Damansara",
  "Desa ParkCity",
  "Jinjang",
  "Kepong",
  "Kuala Lumpur City Centre",
  "Kuchai Lama",
  "Mont Kiara",
  "Pudu",
  "Segambut",
  "Sentul",
  "Seputeh",
  "Setapak",
  "Setiawangsa",
  "Sri Hartamas",
  "Sri Petaling",
  "Taman Tun Dr Ismail",
  "Titiwangsa",
  "Wangsa Maju",
  "Other areas"
];

const MAX_PHOTOS = 5;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

function screeningMessage(result) {
  if (!result) return 'Waiting for screening…';
  if (result.error) return result.error;
  if (result.relevance === 'relevant') return 'Relevant — matches selected category.';
  if (result.relevance === 'unrelated') return 'Unrelated — replace or request review.';
  if (result.reason === 'category_mismatch') return `Category mismatch: AI suggests ${result.category}.`;
  if (result.reason === 'uncertain_unrelated') return 'Partially relevant — AI is uncertain. Please check it.';
  return 'Partially relevant — please check the photo.';
}

function MapPreview({ latitude, longitude }) {
  const lat = Number(latitude);
  const lon = Number(longitude);
  const d = 0.004;
  const bbox = [lon - d, lat - d, lon + d, lat + d].join('%2C');
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lon}`;
  return (
    <iframe
      title="Selected location"
      src={src}
      style={{ width: '100%', height: 240, border: 0, borderRadius: 12 }}
      loading="lazy"
    />
  );
}

function PhotoDropzone({ label, files, onChange, assessments, category, onRetry, disabled, max = MAX_PHOTOS }) {
  const [uploadError, setUploadError] = useState('');
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [previews, setPreviews] = useState([]);

  useEffect(() => {
    const urls = files.map(f => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach(u => URL.revokeObjectURL(u));
  }, [files]);

  function addFiles(list) {
    if (disabled) return;
    const incoming = Array.from(list);
    const images = incoming.filter(f => IMAGE_TYPES.includes(f.type) && f.size > 0 && f.size <= MAX_IMAGE_SIZE);
    setUploadError(images.length !== incoming.length ? 'Only non-empty JPEG, PNG or WebP photos up to 5 MB are accepted.' : files.length + images.length > max ? 'Maximum five photos.' : '');
    if (images.length) onChange([...files, ...images].slice(0, max));
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  }

  return (
    <div>
      <label style={{ display: 'block', marginBottom: 6 }}>{label}</label>
      <div className={`sr-drop ${dragging ? 'is-dragging' : ''}`} onDragOver={e => { e.preventDefault(); if (!disabled) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
        <button type="button" className="sr-browse" disabled={disabled} onClick={() => inputRef.current?.click()}>
          <ImagePlus size={32}/><strong>Upload supporting photos</strong><span>Drag and drop or click to browse</span><small>JPG, PNG, WebP · Max 5 MB per photo</small><span className="sr-browse-label">Browse files</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled}
          multiple
          hidden
          onChange={e => { addFiles(e.target.files); e.target.value = ''; }}
        />
      </div>

      {uploadError && <small role="alert" className="sr-field-error">{uploadError}</small>}
      {previews.length > 0 && (
        <div className="sr-previews">
          {previews.map((src, i) => (
            <div key={src} className="sr-preview">
              <div style={{ position: 'relative' }}>
                <img src={src} alt={`Upload ${i + 1}`} style={{ width: '100%', height: 112, display: 'block', objectFit: 'cover', borderRadius: 8 }} />
                <button
                  type="button"
                  aria-label="Remove photo"
                  disabled={disabled}
                  onClick={() => onChange(files.filter((_, idx) => idx !== i))}
                  style={{
                    position: 'absolute', top: 5, right: 5, width: 22, height: 22,
                    borderRadius: '50%', border: 0, background: '#111', color: '#fff',
                    display: 'grid', placeItems: 'center', cursor: 'pointer',
                  }}
                >
                  <X size={13} />
                </button>
              </div>
              <div role="status" style={{ fontSize: 12, marginTop: 6, color: assessments[i]?.relevance === 'relevant' ? '#15803d' : assessments[i]?.relevance === 'unrelated' || assessments[i]?.error ? '#b91c1c' : assessments[i]?.reason === 'category_mismatch' ? '#c2410c' : '#a16207' }}>
                {!category ? 'Select a category first.' : screeningMessage(assessments[i])}
              </div>
              {assessments[i]?.error && <button type="button" className="btn secondary" disabled={disabled} onClick={onRetry}>Retry screening</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SubmitReport({ ctx }) {
  const { user, refresh, setPage, E: setError, S: setSuccess, Field } = ctx;
  const [form, setForm] = useState({ ...EMPTY_REPORT });
  const [touched, setTouched] = useState({});
  const touch = key => setTouched(previous => ({ ...previous, [key]: true }));
  const [photos, setPhotos] = useState([]);
  const [screening, setScreening] = useState({ category: '', userId: null, results: new Map() });
  const [retry, setRetry] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [reviewQuota, setReviewQuota] = useState(null);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [quotaError, setQuotaError] = useState('');
  const [submissionMode, setSubmissionMode] = useState('');
  const submittingRef = useRef(false);
  const cacheRef = useRef(new Map());
  const assessments = photos.map(photo => screening.category === form.category && screening.userId === user?.id ? screening.results.get(photo) : undefined);
  const screeningComplete =
    photos.length > 0 &&
    assessments.every(
      result =>
        result &&
        !result.error &&
        [
          'relevant',
          'partially_relevant',
          'unrelated'
        ].includes(result.relevance)
    );

  const hasUnrelated = assessments.some(
    result => result?.relevance === 'unrelated'
  );

  const screeningReady =
    screeningComplete && !hasUnrelated;
  const [locating, setLocating] = useState(false);
  const [areaMessage, setAreaMessage] = useState('');
  const [locationError, setLocationError] = useState('');
  const [locationMatches, setLocationMatches] = useState([]);
  const [areaLocked, setAreaLocked] = useState(false);
  const [allowManual, setAllowManual] = useState(false);
  const [manualEnabled, setManualEnabled] = useState(false);
  const needsReview = hasUnrelated;
  const locationRequest = useRef(0);
  useEffect(() => () => { locationRequest.current++; }, []);
  const setField = (key, value) => setForm(previous => ({ ...previous, [key]: value }));

  const [speechLanguage, setSpeechLanguage] = useState('en-MY');
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const recognitionRef = useRef(null);

  const [prediction, setPrediction] = useState(null);
  const [predicting, setPredicting] = useState(false);
  const [predictionError, setPredictionError] = useState('');
  const manualCategoryRef = useRef(false);

  // Load the remaining manual review allowance.
  useEffect(() => {
    if (!user?.id || !needsReview) {
      setReviewQuota(null);
      setQuotaLoading(false);
      setQuotaError('');
      return;
    }

    let cancelled = false;

    async function loadQuota() {
      setQuotaLoading(true);
      setQuotaError('');
      setReviewQuota(null);

      try {
        const result = await api(
          '/reports/manual-review-quota'
        );

        if (!cancelled) {
          setReviewQuota(result);
        }
      } catch (error) {
        if (!cancelled) {
          setQuotaError(
            'Unable to check your review allowance.'
          );
        }
      } finally {
        if (!cancelled) {
          setQuotaLoading(false);
        }
      }
    }

    loadQuota();

    return () => {
      cancelled = true;
    };
  }, [user?.id, needsReview, retry]);

  // Screen each photo sequentially; reuse successful results for unchanged photos.
  useEffect(() => {
    const category = form.category;
    const userId = user?.id;
    const controller = new AbortController();
    const results = new Map();
    for (const file of cacheRef.current.keys()) {
      if (!photos.includes(file)) cacheRef.current.delete(file);
    }
    for (const file of photos) {
      const cached = cacheRef.current.get(file);
      if (cached?.category === category && cached.userId === userId) results.set(file, cached.result);
    }
    const publish = () => {
      if (!controller.signal.aborted) setScreening({ category, userId, results: new Map(results) });
    };
    publish();
    if (!userId || !CATEGORIES.includes(category)) return () => controller.abort();
    async function checkPhotos() {
      for (const file of photos) {
        if (controller.signal.aborted) return;
        if (results.has(file)) continue;
        const data = new FormData();
        data.append('image', file);
        data.append('selected_category', category);
        try {
          const result = await api('/reports/predict-image', { method: 'POST', body: data, signal: controller.signal });
          if (controller.signal.aborted) return;
          if (!['relevant', 'partially_relevant', 'unrelated'].includes(result.relevance)) throw new Error('Invalid screening response.');
          cacheRef.current.set(file, { category, userId, result });
          results.set(file, result);
        } catch (error) {
          if (controller.signal.aborted) return;
          results.set(file, { error: error.message || 'Screening failed. Please retry.' });
        }
        publish();
      }
    }
    checkPhotos();
    return () => controller.abort();
  }, [photos, form.category, user?.id, retry]);

  // Automatically classify the report description
  useEffect(() => {
    const description = form.description.trim();
    let cancelled = false;

    setPrediction(null);
    setPredictionError('');
    setPredicting(false);

    // Clear outdated automatic category selections
    if (!manualCategoryRef.current) {
      setForm(previous => ({
        ...previous,
        category: ''
      }));
    }

    if (!user || !description) {
      return;
    }

    setPredicting(true);

    const timer = setTimeout(async () => {
      try {
        const result = await api('/reports/predict-category', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ description })
        });

        if (cancelled) return;

        setPrediction(result);

        // Apply the suggestion only when the decision score is sufficient
        // and the user has not manually selected a category
        if (
          result.auto_suggest &&
          CATEGORIES.includes(result.suggested_category) &&
          !manualCategoryRef.current
        ) {
          setForm(previous => ({
            ...previous,
            category: result.suggested_category
          }));
        }

      } catch (error) {
        if (!cancelled) {
          setPredictionError(
            'Automatic classification is unavailable. Please select a category manually.'
          );
        }
      } finally {
        if (!cancelled) {
          setPredicting(false);
        }
      }
    }, 800);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.description, user?.id]);

  function selectCategory(value) {
    manualCategoryRef.current = value !== '';
    setField('category', value);
  }


  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      }
    };
  }, []);

  function startVoiceInput() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSpeechError('Voice input is not supported by this browser. Try Chrome or Edge, or type your description.');
      return;
    }
    setSpeechError('');
    const recognition = new SpeechRecognition();
    recognition.lang = speechLanguage;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .filter(result => result.isFinal)
        .map(result => result[0].transcript)
        .join(' ').trim();
      if (transcript) {
        setForm(previous => ({
          ...previous,
          description: previous.description.trim()
            ? `${previous.description.trim()} ${transcript}`
            : transcript,
        }));
      }
    };
    recognition.onerror = (event) => {
      if (event.error !== 'aborted') {
        setSpeechError(`Voice input failed (${event.error}). You can type the description instead.`);
      }
    };
    recognition.onend = () => {
      setIsListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try { recognition.start(); }
    catch (error) {
      setIsListening(false);
      recognitionRef.current = null;
      setSpeechError('Could not start voice input. Please try again.');
    }
  }

  function stopVoiceInput() {
    recognitionRef.current?.stop();
  }

  const hasCoords = form.latitude !== '' && form.longitude !== '';

  function editLocation(value) {
    locationRequest.current++;
    setAllowManual(false); setManualEnabled(false); setLocating(false); setLocationMatches([]); setAreaLocked(false); setLocationError(''); setAreaMessage('');
    setForm(previous => ({...previous,location:value,latitude:'',longitude:'',area:'',locationProof:'',locationFallbackProof:'',location_unverified:false}));
  }
  function chooseLocation(match) {
    setForm(previous => ({...previous,...match,locationFallbackProof:'',location_unverified:false}));
    setAllowManual(false); setManualEnabled(false);
    setAreaLocked(!!match.area); setLocationMatches([]); setLocationError('');
    setAreaMessage(match.area ? 'Area automatically identified and locked.' : 'Location found. Area could not be identified; please select it manually.');
  }
  async function checkLocation(payload, id) {
    try {
      const result = await api('/reports/validate-location',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      if (id !== locationRequest.current) return;
      if (!result.matches.length) { setAllowManual(!!result.allowManual); setField('locationFallbackProof',result.locationFallbackProof || ''); setLocationError(result.allowManual ? '' : (result.message || 'No matching location found. Try a more specific address.')); setAreaMessage(''); setManualEnabled(false); }
      else if (result.matches.length === 1) chooseLocation(result.matches[0]);
      else { setLocationMatches(result.matches); setAreaMessage('Select the matching incident location below.'); }
    } catch(error) { if(id === locationRequest.current) { setLocationError(error.message || 'Location validation failed. Please retry.'); } }
    finally { if(id === locationRequest.current) setLocating(false); }
  }
  function validateAddress() {
    const query = form.location.trim();
    if (!query || locating || submitting || form.locationProof) return;
    editLocation(query); setLocating(true);
    checkLocation({query},locationRequest.current);
  }
  function locateForReport() {
    editLocation(form.location); setLocating(true);
    const id = locationRequest.current;
    if (import.meta.env.DEV) { checkLocation({latitude:3.2150,longitude:101.7280},id); return; }
    if (!navigator.geolocation) {setLocating(false);setLocationError('Location detection unavailable. Enter an address manually.');return;}
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(id === locationRequest.current) checkLocation({latitude:coords.latitude,longitude:coords.longitude},id);
    },()=>{if(id === locationRequest.current){setLocating(false);setLocationError('Unable to access your location. Enter an address manually.');}}, {timeout:15000,maximumAge:0});
  }

  async function submitReport(event) {
    event.preventDefault();

    const manualReview =
      event.nativeEvent?.submitter?.value === 'manual_review';

    if (submittingRef.current || submitting || locating || predicting) {
      return;
    }

    if ((!form.locationProof && !form.location_unverified) || !form.location.trim() || !form.description.trim()) {
      setError('Please complete the location and description.');
      return;
    }

    if (!CATEGORIES.includes(form.category)) {
      setError('Please select a report category.');
      return;
    }

    if (!REPORT_AREAS.includes(form.area)) {
      setError('Please select the incident area.');
      return;
    }

    if (!screeningComplete) {
      setError('Please complete screening for all photos.');
      return;
    }

    if (manualReview) {
      if (!needsReview) {
        setError('Your report can be published normally.');
        return;
      }

      if (!reviewQuota || reviewQuota.remaining <= 0) {
        setError('No manual review requests are available.');
        return;
      }

      const confirmed = window.confirm(
        'Request manual review?\n\n' +
        'This will use one of your three daily review requests. ' +
        'Your report will remain hidden until an administrator approves it.'
      );

      if (!confirmed) return;

    } else if (!screeningReady || needsReview) {
      setError(
        'Remove or replace unrelated photos, or request manual review.'
      );
      return;
    }

    recognitionRef.current?.abort();

    submittingRef.current = true;
    setSubmitting(true);

    setSubmissionMode(
      manualReview ? 'manual_review' : 'publish'
    );

    const formData = new FormData();

    Object.entries(form).forEach(([key, value]) =>
      formData.append(key, value)
    );

    formData.append(
      'manual_review',
      String(manualReview)
    );

    photos.forEach(file =>
      formData.append('images', file)
    );

    try {
      const result = await api('/reports', {
        method: 'POST',
        body: formData
      });

      setSuccess(
        result.publication_status === 'under_review'
          ? 'Manual review requested successfully. Your report is awaiting admin approval.'
          : 'Your report has been published successfully.'
      );

      // Reset ML prediction state
      manualCategoryRef.current = false;
      setPrediction(null);
      setPredictionError('');
      setPredicting(false);

      // Reset form and screening state
      setForm({ ...EMPTY_REPORT });
      setAllowManual(false); setManualEnabled(false); setAreaLocked(false); setAreaMessage(''); setLocationError('');
      setPhotos([]);
      setReviewQuota(null);
      setAreaMessage('');
      setAreaLocked(false); setLocationMatches([]); setLocationError('');
      cacheRef.current.clear();

      setPage('myreports');
      await refresh();

    } catch (error) {
      setError(error.message);

      // Refresh quota after a failed manual review request.
      if (manualReview) {
        setRetry(n => n + 1);
      }

    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setSubmissionMode('');
    }
  }



  const valid = {
    location: (!!form.locationProof || form.location_unverified) && !!form.location.trim(),
    area: REPORT_AREAS.includes(form.area),
    description: !!form.description.trim(),
    category: CATEGORIES.includes(form.category),
    photos: photos.length > 0,
    screening: screeningComplete
  };
  const requirements = [
    ['location', 'Confirm incident location', locating ? 'Checking location…' : allowManual && form.locationFallbackProof ? (manualEnabled ? 'Select the area and confirm the unverified address.' : 'Choose Enter location manually or check another address.') : 'Enter an address and check it, or use your location.'],
    ['area', 'Select incident area', 'Choose the area where the incident occurred.'],
    ['description', 'Enter report description', 'Describe the issue you observed.'],
    ['category', 'Select report category', predicting ? 'AI is analysing your description…' : 'Choose a category manually or use the AI suggestion.'],
    ['photos', 'Upload at least one photo', 'Add 1–5 supporting photos.'],
    ['screening', 'Complete AI photo screening', !valid.photos ? 'Upload photos first.' : !valid.category ? 'Select a category first.' : assessments.some(r => r?.error) ? 'Retry failed photo screening.' : 'Wait for all photos to be screened.']
  ];
  const completed = requirements.filter(([key]) => valid[key]).length;
  const allComplete = completed === requirements.length;
  const busy = submitting || predicting || locating;
  const canReview = needsReview && allComplete && !busy && !quotaLoading && !!reviewQuota && reviewQuota.remaining > 0;
  const canPublish = allComplete && screeningReady && !needsReview && !busy;
  const fieldError = (key, message) => touched[key] && !valid[key] ? <small id={`sr-error-${key}`} className="sr-field-error" role="alert">{message}</small> : null;

  // Presentation only: keep the existing prediction and manual selection logic.
  const suggestedCategory = prediction?.auto_suggest && CATEGORIES.includes(prediction.suggested_category)
    ? prediction.suggested_category : '';
  const categoryNotice = manualCategoryRef.current && form.category ? {
    tone: 'manual', Icon: CheckCircle, title: 'Category selected manually',
    message: `Your selected category: ${form.category}.`,
    hint: suggestedCategory && suggestedCategory !== form.category ? `AI suggested ${suggestedCategory}. Your selection is kept.` : ''
  } : predicting ? {
    tone: 'neutral', Icon: LoaderCircle, title: 'Analysing your description…',
    message: 'Identifying the most suitable report category.'
  } : predictionError ? {
    tone: 'error', Icon: CircleAlert, title: 'AI detection unavailable', message: predictionError
  } : suggestedCategory ? {
    tone: suggestedCategory === 'Unsafe heat conditions' ? 'heat' : 'cooling',
    Icon: Sparkles, title: 'AI-assisted category detection',
    message: `Suggested category: ${suggestedCategory}`,
    hint: 'You can change the suggested category if necessary.'
  } : prediction ? {
    tone: 'neutral', Icon: CircleHelp, title: 'No category suggested',
    message: "We couldn't confidently identify a suitable category. Please review your description or select a category manually."
  } : {
    tone: 'neutral', Icon: Sparkles, title: 'AI-assisted category detection',
    message: 'Enter a description to automatically suggest a category.'
  };

  if (!user) return null;

  return (
    <section className="sr-page">
      <header className="sr-hero">
        <div>
          <span className="sr-eyebrow">MAKE A DIFFERENCE</span><h2>Submit a community report</h2>
          <p>Provide clear details and at least one supporting photo. Reports must relate to Kuala Lumpur.</p>
        </div><FileText size={56} aria-hidden="true"/>
      </header>
      <form className="sr-form" onSubmit={submitReport}>
        <section className="sr-section sr-location"><div className="sr-section-head"><span><MapPin size={23}/></span><div><h3>01 · Incident location</h3><p>Where did the issue occur?</p></div></div><div className="sr-location-grid">
        <Field label="Location / address *">
          <input required maxLength={250} aria-invalid={!!locationError} onBlur={() => touch('location')} value={form.location} disabled={locating || submitting} onChange={e => editLocation(e.target.value)} placeholder="Street, landmark or neighbourhood" />
          {locationError && <small role="alert" className="sr-field-error">{locationError}</small>}
          {!form.locationProof && !manualEnabled && <button type="button" className="sr-check-address" disabled={locating || submitting || !form.location.trim()} onClick={validateAddress}>{locating ? 'Checking location…' : 'Check address'}</button>}
          {allowManual && form.locationFallbackProof && <small role="status">Unable to automatically verify this address. You may enter the location manually.</small>}
          {allowManual && form.locationFallbackProof && <button type="button" className="sr-check-address" disabled={submitting || locating} onClick={()=>{setManualEnabled(!manualEnabled);setForm(previous=>({...previous,area:'',location_unverified:false}));setAreaMessage(manualEnabled?'':'Select the incident area manually.');}}>{manualEnabled?'Cancel manual entry':'Enter location manually'}</button>}
          {form.locationProof && <small className="sr-location-ok" role="status"><CheckCircle size={14}/> Location matched within Kuala Lumpur.</small>}
        </Field>
        <div className="locatebtn">
          <button type="button" className="btn secondary"  onClick={locateForReport} disabled={locating || submitting}>
            <LocateFixed size={15} /> {locating ? 'Locating…' : 'Use my location'}
          </button>
        </div>
        {locationMatches.length > 0 && <div className="span2 sr-location-matches"><strong>Select the correct location</strong>{locationMatches.map(match => <button type="button" key={match.locationProof} onClick={()=>chooseLocation(match)}>{match.location}</button>)}</div>}
        <div className="span2">
          <div className="field" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) touch("area"); }}>
            <span>Area *</span>
            <SearchableSelect label="Incident area (required)" value={form.area} options={REPORT_AREAS} emptyLabel="Select incident area" allowEmpty={false} disabled={locating || submitting || (!form.locationProof && !(manualEnabled && form.locationFallbackProof)) || areaLocked} onChange={value => { setForm(previous => ({...previous,area:value,location_unverified:false})); touch('area'); }}/>
            {(form.locationProof || (manualEnabled && form.locationFallbackProof)) && !areaMessage && fieldError('area', 'Please select the incident area.')}
          </div>
          <small role="status">{areaMessage || 'Choose the area where the incident occurred, not necessarily where you live.'}</small>
          {manualEnabled && allowManual && form.locationFallbackProof && <label style={{display:'flex',alignItems:'flex-start',gap:8,marginTop:12}}><input type="checkbox" style={{width:'auto',flexShrink:0}} checked={form.location_unverified} disabled={submitting || !REPORT_AREAS.includes(form.area)} onChange={e=>setField('location_unverified',e.target.checked)}/><span>I confirm that the incident address and selected area are correct.</span></label>}
        </div>
        {hasCoords && (
          <div className="span2">
            <MapPreview latitude={form.latitude} longitude={form.longitude} />
          </div>
        )}

        </div></section>
        <section className="sr-section sr-details"><div className="sr-section-head"><span><FileText size={23}/></span><div><h3>02 · Incident details</h3><p>Tell us what happened.</p></div></div>
        <div className="span2 report-description">
          <div className="report-description-header">
            <label htmlFor="report-description">Description *</label>
            <div className="report-language">
              <span>Voice language</span>
              <select
                aria-label="Voice input language"
                value={speechLanguage}
                disabled={isListening || submitting}
                onChange={e => setSpeechLanguage(e.target.value)}
              >
                <option value="en-MY">English</option>
                <option value="ms-MY">Bahasa Melayu</option>
                <option value="zh-CN">Mandarin</option>
              </select>
            </div>
          </div>
          <div className="report-description-input">
            <textarea
              id="report-description"
              onBlur={() => touch("description")}
              aria-invalid={!!touched.description && !valid.description}
              aria-describedby={touched.description && !valid.description ? "sr-error-description" : undefined}
              required
              rows={5}
              disabled={submitting}
              value={form.description}
              onChange={e => setField('description', e.target.value)}
              placeholder="What happened, when and what safety concern did you observe?"
            />
            <button
              type="button"
              disabled={submitting}
              className={`report-mic-btn ${isListening ? 'recording' : ''}`}
              onClick={isListening ? stopVoiceInput : startVoiceInput}
              aria-label={isListening ? 'Stop listening' : 'Speak description'}
              title={isListening ? 'Stop listening' : 'Speak description'}
              aria-pressed={isListening}
            >
              {isListening ? <Square size={16} /> : <Mic size={19} />}
            </button>
          </div>
          {fieldError("description", "Please enter a report description.")}
          {isListening && <small className="report-listening" role="status">Listening... Speak now.</small>}
          {speechError && <small className="report-speech-error" role="alert">{speechError}</small>}
          <small className="report-description-hint">Type or tap the microphone to describe the issue.</small>
        </div>
        <div className="span2">
          <Field label="Category *">
            <select
              required
              disabled={submitting}
              value={form.category}
              onBlur={() => touch("category")}
              aria-invalid={!!touched.category && !valid.category}
              aria-describedby={touched.category && !valid.category ? "sr-error-category" : undefined}
              onChange={e => selectCategory(e.target.value)}
            >
              <option value="">Select a category</option>

              {CATEGORIES.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            {fieldError("category", "Please select a report category.")}
          </Field>

          <div className={`sr-ai sr-category-ai sr-ai--${categoryNotice.tone}`} role="status" aria-live="polite">
            <strong><categoryNotice.Icon size={18} aria-hidden="true"/> {categoryNotice.title}</strong>
            <div className="sr-ai-result">{categoryNotice.message}</div>
            {categoryNotice.hint && <small>{categoryNotice.hint}</small>}
          </div>
        </div>
        </section>
        <section className="sr-section sr-evidence"><div className="sr-section-head"><span><Camera size={23}/></span><div><h3>03 · Supporting evidence</h3><p>Add photos of the reported issue.</p></div><b className="sr-count">{photos.length} / 5</b></div>
        <div className="span2">
          <PhotoDropzone label="Supporting photos * (1–5)" files={photos} onChange={files => { setPhotos(files); touch("photos"); }} assessments={assessments} category={form.category} onRetry={() => setRetry(n => n + 1)} disabled={submitting} />
          {fieldError("photos", "Please upload at least one supporting photo.")}
          <div className="sr-ai"><strong><ShieldCheck size={18}/> AI photo screening</strong><small>AI checks photo relevance, not whether the incident is genuine.</small></div>
          {needsReview && (
            <div role="alert" className="sr-warning">
              <strong style={{ color: '#b91c1c' }}>Unrelated photo detected</strong>
              <p style={{ fontSize: 13, margin: '8px 0' }}>
                Remove or replace unrelated photos before publishing. If you believe the AI assessment is incorrect, you may request a manual review.
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid #fca5a5' }}>
                <span style={{ fontSize: 13 }}>Review requests remaining today</span>
                <strong>{quotaLoading ? 'Checking…' : reviewQuota ? `${reviewQuota.remaining}/${reviewQuota.limit}` : '—'}</strong>
              </div>
              {quotaError && (
                <div>
                  <small style={{ color: '#b91c1c' }}>{quotaError}</small>
                  <button type="button" className="btn secondary" disabled={submitting} onClick={() => setRetry(n => n + 1)}>Retry</button>
                </div>
              )}
              {reviewQuota?.remaining === 0 && (
                <p style={{ color: '#b91c1c', fontSize: 13 }}>Daily limit reached. Your allowance resets at midnight Malaysia time.</p>
              )}
              <small style={{ display: 'block', marginTop: 6 }}>Manual review reports will not appear in the Community Feed until approved by an administrator.</small>
            </div>
          )}
          {!assessments.some(r => r?.relevance === 'unrelated' || r?.error || !r) && assessments.some(r => r?.relevance === 'partially_relevant') && <p className="sr-photo-advisory"><CircleAlert size={15} aria-hidden="true"/><span>Some photos are partially relevant. Please review them before publishing.</span></p>}
        </div>

        </section>
        <section className="sr-requirements" aria-labelledby="sr-requirements-title">
          <div className="sr-requirements-head"><h3 id="sr-requirements-title">Submission requirements</h3><span>{completed} / {requirements.length} completed</span></div>
          <progress value={completed} max={requirements.length} aria-label="Submission requirements completed" />
          <ul>{requirements.map(([key, label, hint]) => <li key={key} className={valid[key] ? 'is-complete' : ''}>
            {valid[key] ? <CheckCircle size={18} aria-hidden="true"/> : <CircleHelp size={18} aria-hidden="true"/>}
            <div><strong>{label}</strong>{!valid[key] && <small>{hint}</small>}</div>
          </li>)}</ul>
          <p role="status" aria-live="polite">{submitting ? 'Submitting your report…' : !allComplete ? 'Complete the remaining requirements to continue.' : locating ? 'Waiting for location detection…' : predicting ? 'Waiting for category detection…' : needsReview ? quotaLoading ? 'Checking manual review allowance…' : quotaError ? 'Retry the review allowance check or replace unrelated photos.' : !reviewQuota || reviewQuota.remaining <= 0 ? 'Manual review is unavailable. Replace unrelated photos, or try again tomorrow.' : 'Ready to request manual review.' : 'All requirements completed. Your report is ready to publish.'}</p>
        </section>
        <div className="sr-actions">
          <button
            type="button"
            className="btn secondary"
            disabled={submitting}
            onClick={() => setPage('myreports')}
          >
            Cancel
          </button>

          {needsReview ? (
            <button
              type="submit"
              value="manual_review"
              className="btn primary"
              disabled={!canReview}
            >
              {submitting && submissionMode === 'manual_review'
                ? 'Requesting review…'
                : 'Request manual review'}
            </button>
          ) : (
            <button
              type="submit"
              value="publish"
              className="btn primary"
              disabled={!canPublish}
            >
              {submitting
                ? 'Publishing…'
                : <><Send size={16}/> Publish report</>}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}