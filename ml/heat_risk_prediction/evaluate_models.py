"""Backfill honest held-out evaluation without changing the production model.

The production bundle was refitted through the whole dataset. Do not evaluate
that bundle on its training rows. Recreate each candidate on only the original
pre-test partition and score the same untouched chronological test interval.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import pandas as pd
import sklearn
from forecast import ROOT, COLUMNS, API_COLUMNS, frame_from_hourly, prepare, candidate_models, candidate_metrics


def evaluate(dataset, output=None):
    dataset=Path(dataset); output=Path(output or ROOT/'models/feels-like-evaluation.json')
    metadata=json.loads(output.read_text(encoding='utf8'))
    if hashlib.sha256(dataset.read_bytes()).hexdigest()!=metadata['dataset_sha256']:
        raise ValueError('Dataset differs from the existing model evaluation; use the exact original CSV or retrain intentionally.')
    raw=pd.read_csv(dataset)
    frame=frame_from_hourly({'time':raw.time,**{a:raw[c] for c,a in zip(COLUMNS,API_COLUMNS)}})
    x,y,tr,va,te=prepare(frame)
    expected=metadata['partitions']['test']
    if [str(te.min()),str(te.max())]!=expected:
        raise ValueError('Test partition differs from the saved evaluation.')
    fit_rows=x.index[x.index+pd.Timedelta(hours=72)<te[0]]
    results={}
    for name,model in candidate_models().items():
        print('Held-out evaluation: fitting '+name, file=sys.stderr, flush=True)
        model.fit(x.loc[fit_rows],y.loc[fit_rows])
        predictions=model.predict(x.loc[te])
        results.update(candidate_metrics(y.loc[te].values,{name:predictions}))
        print('Completed '+name, file=sys.stderr, flush=True)
    metadata['candidate_evaluation']=results
    metadata['evaluation_method']={'split':'Chronological held-out test with 72-hour embargo',
        'labels':['Low','Moderate','High'], 'macro_average':'Equal weight over all three risk bands; zero_division=0',
        'overall_unit':'Origin/lead-time forecast pairs across 72 horizons',
        'fit_origins':len(fit_rows),'test_origins':len(te),'evaluator_scikit_learn':sklearn.__version__,
        'production_model_changed':False,'dataset_sha256':metadata['dataset_sha256']}
    temporary=output.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(metadata,indent=2,allow_nan=False),encoding='utf8');temporary.replace(output)
    return {name:item['overall'] for name,item in results.items()}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset',required=True)
    parser.add_argument('--output')
    args=parser.parse_args()
    print(json.dumps(evaluate(args.dataset,args.output),indent=2,allow_nan=False))
