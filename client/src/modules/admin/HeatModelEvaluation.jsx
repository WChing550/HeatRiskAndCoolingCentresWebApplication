import React, { useEffect, useState } from 'react';
import { FlaskConical, ShieldCheck, Info } from 'lucide-react';
import { api } from '../../lib/api.js';

const names = {
  linear_regression: 'Linear Regression',
  random_forest: 'Random Forest',
  gradient_boosting: 'Gradient Boosting',
};

const percent = (v) =>
  Number.isFinite(v) ? (v * 100).toFixed(1) + '%' : '—';

const num = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : '—');

const date = (v) =>
  v
    ? new Date(v).toLocaleDateString('en-MY', {
        timeZone: 'Asia/Kuala_Lumpur',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

const bands = ['Low', 'Moderate', 'High'];

export default function HeatModelEvaluation() {
  const [data, D] = useState(null),
    [error, E] = useState(''),
    [horizon, H] = useState('overall'),
    [selected, S] = useState('random_forest');

  useEffect(() => {
    let live = true;

    api('/admin/forecast/status')
      .then((v) => live && D(v))
      .catch((e) => live && E(e.message));

    return () => {
      live = false;
    };
  }, []);

  const model = data?.model,
    candidates = model?.candidate_evaluation;

  const metric = (key) =>
    horizon === 'overall'
      ? candidates?.[key]?.overall
      : candidates?.[key]?.horizons?.[horizon];

  const chosen = metric(selected);

  return (
    <section
      className="panel model-evaluation"
      aria-label="Heat risk model evaluation"
    >
      <header className="me-heading">
        <div>
          <small className="eyebrow">
            <FlaskConical size={16} /> MODEL EVALUATION
          </small>
          <h3>Heat risk model performance</h3>
          <p>Compare all three models on the same held-out weather data.</p>
        </div>

        <span className="me-private">
          <ShieldCheck size={17} />Admin only
        </span>
      </header>

      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading model evaluation…</p>
      ) : !candidates ? (
        <p role="status">
          Detailed candidate evaluation is not available yet. Run
          evaluate_models.py using your original weather dataset.
        </p>
      ) : (
        <>
          <div className="me-context">
            <div>
              <small>Test period</small>
              <b>
                {date(model.partitions?.test?.[0])} – {date(model.partitions?.test?.[1])}
              </b>
            </div>

            <div>
              <small>Test origins</small>
              <b>
                {Number(
                  model.evaluation_method?.test_origins ||
                    metric('linear_regression')?.samples /
                      (horizon === 'overall' ? 72 : 1) ||
                    0,
                ).toLocaleString()}
              </b>
            </div>

            <label>
              Forecast lead time
              <select value={horizon} onChange={(e) => H(e.target.value)}>
                <option value="overall">All 72 hourly lead times</option>
                {[6, 12, 24, 48, 72].map((h) => (
                  <option value={h} key={h}>
                    +{h} hours
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="me-models">
            {Object.entries(names).map(([key, label]) => {
              const m = metric(key);

              return (
                <button
                  type="button"
                  key={key}
                  className={'me-model ' + (selected === key ? 'selected' : '')}
                  aria-pressed={selected === key}
                  onClick={() => S(key)}
                >
                  <small>{label}</small>
                  <strong>{percent(m?.risk_accuracy)}</strong>
                  <span>Risk accuracy</span>
                  <div>
                    <span>
                      Macro F1 <b>{num(m?.risk_f1_macro, 3)}</b>
                    </span>
                    <span>
                      MAE <b>{num(m?.feels_like_mae_c)}°C</b>
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="tablewrap">
            <table
              className="me-comparison"
              aria-label="Heat risk model comparison"
            >
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Accuracy</th>
                  <th>
                    Precision
                    <br />
                    (macro)
                  </th>
                  <th>
                    Recall
                    <br />
                    (macro)
                  </th>
                  <th>
                    F1-score
                    <br />
                    (macro)
                  </th>
                  <th>
                    F1-score
                    <br />
                    (weighted)
                  </th>
                  <th>
                    Balanced
                    <br />
                    accuracy
                  </th>
                  <th>MAE °C</th>
                  <th>RMSE °C</th>
                  <th>R²</th>
                </tr>
              </thead>

              <tbody>
                {Object.entries(names).map(([key, label]) => {
                  const m = metric(key);

                  return (
                    <tr key={key}>
                      <th>{label}</th>
                      <td>{percent(m?.risk_accuracy)}</td>
                      <td>{percent(m?.risk_precision_macro)}</td>
                      <td>{percent(m?.risk_recall_macro)}</td>
                      <td>{num(m?.risk_f1_macro, 3)}</td>
                      <td>{num(m?.risk_f1_weighted, 3)}</td>
                      <td>{percent(m?.risk_balanced_accuracy)}</td>
                      <td>{num(m?.feels_like_mae_c)}</td>
                      <td>{num(m?.feels_like_rmse_c)}</td>
                      <td>{num(m?.feels_like_r2, 3)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="me-detail">
            <div>
              <h4>{names[selected]} · scores by risk level</h4>

              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Risk</th>
                      <th>Precision</th>
                      <th>Recall</th>
                      <th>F1</th>
                      <th>Actual samples</th>
                    </tr>
                  </thead>

                  <tbody>
                    {bands.map((level) => {
                      const m = chosen?.per_class?.[level];

                      return (
                        <tr key={level}>
                          <th>{level}</th>
                          <td>{m?.support ? percent(m.precision) : 'N/A'}</td>
                          <td>{m?.support ? percent(m.recall) : 'N/A'}</td>
                          <td>{m?.support ? num(m.f1, 3) : 'N/A'}</td>
                          <td>{m?.support?.toLocaleString() ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4>Confusion matrix</h4>

              <table className="me-confusion">
                <thead>
                  <tr>
                    <th>Actual / predicted</th>
                    {bands.map((l) => (
                      <th key={l}>{l}</th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {bands.map((a) => (
                    <tr key={a}>
                      <th>{a}</th>
                      {bands.map((b) => (
                        <td className={a === b ? 'correct' : ''} key={b}>
                          {chosen?.risk_confusion?.[a]?.[b]?.toLocaleString() ??
                            '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <details className="me-explainer">
            <summary>
              <Info size={16} />How to read these results
            </summary>

            <p>
              Each model predicts numerical weather values. Predicted heat index
              is converted into Low (≤32°C), Moderate (&gt;32–40°C) and High
              (&gt;40°C) risk before classification scoring.
            </p>

            <p>
              Accuracy measures correct labels. Precision measures how often a
              predicted label is correct. Recall measures how many actual cases
              are detected. F1 balances precision and recall. Macro scores weight
              all three bands equally, using zero for undefined divisions.
              Weighted F1 accounts for sample counts. Balanced accuracy averages
              recall over bands present in the test data.
            </p>

            <p>
              MAE and RMSE measure heat index error in °C; lower is better. R²
              compares predictions with a mean-value baseline. N/A means there
              are no actual test samples for that band. All-lead-time results
              pool repeated origin/lead-time pairs, not independent observations.
            </p>

            <p>
              Testing follows training in time with a 72-hour embargo. The
              reference is archived Open-Meteo modelled weather. Inspect class
              support before drawing conclusions about rare High Risk conditions.
            </p>
          </details>
        </>
      )}
    </section>
  );
}