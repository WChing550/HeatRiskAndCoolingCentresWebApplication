import React, { useState, useEffect, useRef } from 'react';
import {
  LocateFixed,
  ImagePlus,
  X,
  Mic,
  Square,
  Sparkles,
  LoaderCircle
} from 'lucide-react';
import { api } from '../../lib/api.js';

const EMPTY_REPORT = {
  category: '',
  description: '',
  location: '',
  latitude: '',
  longitude: ''
};

const CATEGORIES = [
  'Unsafe heat conditions',
  'Cooling centre issue',
];

const MAX_PHOTOS = 5;

async function reverseGeocode(lat, lon) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) throw new Error('Geocoding failed');
    const data = await res.json();
    return data.display_name || '';
  } catch {
    return '';
  }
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

function PhotoDropzone({ label, files, onChange, max = MAX_PHOTOS }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [previews, setPreviews] = useState([]);

  useEffect(() => {
    const urls = files.map(f => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach(u => URL.revokeObjectURL(u));
  }, [files]);

  function addFiles(list) {
    const images = Array.from(list).filter(f => f.type.startsWith('image/'));
    onChange([...files, ...images].slice(0, max));
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  }

  return (
    <div>
      <label style={{ display: 'block', marginBottom: 6 }}>{label}</label>
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        style={{
          border: `2px dashed ${dragging ? '#2563eb' : '#9ca3af'}`,
          background: dragging ? 'rgba(37,99,235,0.06)' : 'transparent',
          borderRadius: 12,
          padding: 20,
          textAlign: 'center',
          cursor: 'pointer',
        }}
      >
        <ImagePlus size={22} />
        <p style={{ margin: '6px 0 0' }}>
          Drag & drop images here, or click to browse ({files.length}/{max})
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={e => { addFiles(e.target.files); e.target.value = ''; }}
        />
      </div>

      {previews.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          {previews.map((src, i) => (
            <div key={src} style={{ position: 'relative' }}>
              <img src={src} alt={`Upload ${i + 1}`} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8 }} />
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => onChange(files.filter((_, idx) => idx !== i))}
                style={{
                  position: 'absolute', top: -6, right: -6, width: 22, height: 22,
                  borderRadius: '50%', border: 0, background: '#111', color: '#fff',
                  display: 'grid', placeItems: 'center', cursor: 'pointer',
                }}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SubmitReport({ ctx }) {
  const { user, locate, refresh, setPage, E: setError, S: setSuccess, Field } = ctx;
  const [form, setForm] = useState({ ...EMPTY_REPORT });
  const [photos, setPhotos] = useState([]);
  const [locating, setLocating] = useState(false);
  const setField = (key, value) => setForm(previous => ({ ...previous, [key]: value }));

  const [speechLanguage, setSpeechLanguage] = useState('en-MY');
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const recognitionRef = useRef(null);

  const [prediction, setPrediction] = useState(null);
  const [predicting, setPredicting] = useState(false);
  const [predictionError, setPredictionError] = useState('');
  const manualCategoryRef = useRef(false);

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

  function locateForReport() {
    setLocating(true);
    locate(async (coords) => {
      const lat = String(coords.latitude);
      const lon = String(coords.longitude);
      setForm(previous => ({ ...previous, latitude: lat, longitude: lon }));
      const address = await reverseGeocode(lat, lon);
      setForm(previous => ({
        ...previous,
        location: address || previous.location || 'My current location',
      }));
      setLocating(false);
    });
  }


  async function submitReport(event) {
    event.preventDefault();

    if (!CATEGORIES.includes(form.category)) {
      setError('Please select a report category.');
      return;
    }

    recognitionRef.current?.abort();

    const formData = new FormData();

    Object.entries(form).forEach(([key, value]) =>
      formData.append(key, value)
    );

    photos.forEach(file =>
      formData.append('images', file)
    );

    try {
      await api('/reports', {
        method: 'POST',
        body: formData
      });

      setSuccess('Report submitted for review.');

      // Reset ML prediction state
      manualCategoryRef.current = false;
      setPrediction(null);
      setPredictionError('');
      setPredicting(false);

      // Reset report form
      setForm({ ...EMPTY_REPORT });
      setPhotos([]);

      setPage('myreports');
      await refresh();

    } catch (error) {
      setError(error.message);
    }
  }

  if (!user) return null;

  return (
    <section className="panel">
      <header className="panelhead">
        <div>
          <h3>Submit a community report</h3>
          <p>Provide clear details and optional photo evidence. Reports must relate to Kuala Lumpur.</p>
        </div>
      </header>
      <form className="formgrid" onSubmit={submitReport}>
        <Field label="Location / address *">
          <input required value={form.location} onChange={e => setField('location', e.target.value)} placeholder="Street, landmark or neighbourhood" />
        </Field>
        <div className="locatebtn">
          <button type="button" className="btn secondary" style={{ marginTop: "24px" }} onClick={locateForReport} disabled={locating}>
            <LocateFixed size={15} /> {locating ? 'Locating…' : 'Use my location'}
          </button>
        </div>
        {hasCoords && (
          <div className="span2">
            <MapPreview latitude={form.latitude} longitude={form.longitude} />
          </div>
        )}

        <div className="span2 report-description">
          <div className="report-description-header">
            <label htmlFor="report-description">Description *</label>
            <div className="report-language">
              <span>Voice language</span>
              <select
                aria-label="Voice input language"
                value={speechLanguage}
                disabled={isListening}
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
              required
              rows={5}
              value={form.description}
              onChange={e => setField('description', e.target.value)}
              placeholder="What happened, when and what safety concern did you observe?"
            />
            <button
              type="button"
              className={`report-mic-btn ${isListening ? 'recording' : ''}`}
              onClick={isListening ? stopVoiceInput : startVoiceInput}
              aria-label={isListening ? 'Stop listening' : 'Speak description'}
              title={isListening ? 'Stop listening' : 'Speak description'}
              aria-pressed={isListening}
            >
              {isListening ? <Square size={16} /> : <Mic size={19} />}
            </button>
          </div>
          {isListening && <small className="report-listening" role="status">Listening... Speak now.</small>}
          {speechError && <small className="report-speech-error" role="alert">{speechError}</small>}
          <small className="report-description-hint">Type or tap the microphone to describe the issue.</small>
        </div>
        <div className="span2">
          <Field label="Category *">
            <select
              required
              value={form.category}
              onChange={e => selectCategory(e.target.value)}
            >
              <option value="">Select a category</option>

              {CATEGORIES.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </Field>

          <div
            role="status"
            style={{
              marginTop: 8,
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            {predicting ? (
              <>
                <LoaderCircle size={15} />
                Analysing your description...
              </>
            ) : predictionError ? (
              <span style={{ color: '#b45309' }}>
                {predictionError}
              </span>
            ) : prediction?.auto_suggest &&
              CATEGORIES.includes(prediction.suggested_category) ? (
              <>
                <Sparkles size={16} color="#16a34a" />

                <span style={{ color: '#15803d' }}>
                  {form.category === prediction.suggested_category
                    ? `AI suggestion: ${prediction.suggested_category}`
                    : `AI suggested ${prediction.suggested_category}. Your selection is kept.`}

                </span>
              </>
            ) : prediction?.category === 'Unrelated' ? (
              <span style={{ color: '#b45309' }}>
                Your description may not match the available report categories.
                Please review it or select a category manually.
              </span>
            ) : prediction ? (
              <span style={{ color: '#b45309' }}>
                Unable to confidently determine the category.
                Please select a category manually.
              </span>
            ) : (
              <span style={{ color: '#6b7280' }}>
                Enter a description to automatically suggest a category.
              </span>
            )}
          </div>

          <small style={{ color: '#6b7280' }}>
            You can change the suggested category if necessary.
          </small>
        </div>
        <div className="span2">
          <PhotoDropzone label="Supporting photos (optional)" files={photos} onChange={setPhotos} />
        </div>
        <div className="actions span2">
          <button type="button" className="btn secondary" onClick={() => setPage('myreports')}>Cancel</button>
          <button type="submit" className="btn primary">Submit for review ↗</button>
        </div>


      </form>
    </section>
  );
}