import React, { useEffect, useState } from 'react';
import { FlaskConical, ShieldCheck } from 'lucide-react';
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
          <p>Historical held-out test results</p>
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

              <div className="tablewrap"><table className="me-confusion">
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
              </table></div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}