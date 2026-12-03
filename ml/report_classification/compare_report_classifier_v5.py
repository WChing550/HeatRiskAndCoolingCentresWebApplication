"""Select candidate using grouped CV, then tune its threshold on validation only."""
from pathlib import Path
import json
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import Pipeline, FeatureUnion
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import MultinomialNB
from sklearn.svm import LinearSVC
from sklearn.model_selection import StratifiedGroupKFold, cross_validate
from sklearn.metrics import accuracy_score, f1_score

BASE = Path(__file__).resolve().parent
LABELS = {'Unsafe heat conditions', 'Cooling centre issue', 'Unrelated'}
OUT = BASE / 'evaluation' / 'v5_selection'

def load(split):
    d = pd.read_csv(BASE / 'dataset' / f'report_categories_v5_{split}.csv', encoding='utf-8-sig')
    if d[['description','category','scenario_id']].isna().any().any() or set(d.category) != LABELS or d.description.str.strip().eq('').any():
        raise ValueError(f'Invalid {split} dataset')
    return d

def check_disjoint(a,b):
    if set(a.scenario_id) & set(b.scenario_id) or set(a.description.str.strip().str.casefold()) & set(b.description.str.strip().str.casefold()):
        raise ValueError('Dataset overlap detected')

def build(algorithm, features):
    char = TfidfVectorizer(analyzer='char', ngram_range=(2,5), sublinear_tf=True)
    word = TfidfVectorizer(analyzer='word', ngram_range=(1,2), sublinear_tf=True, token_pattern=r'(?u)\b\w+\b')
    vectorizer = {'char':char,'word':word,'combined':FeatureUnion([('char',char),('word',word)])}[features]
    classifier = {'svm':LinearSVC(max_iter=10000,random_state=42), 'lr':LogisticRegression(max_iter=1000,random_state=42), 'nb':MultinomialNB()}[algorithm]
    return Pipeline([('tfidf',vectorizer),('classifier',classifier)])

def scores(model, texts, method="max"):
    pred = model.predict(texts)
    values = model.decision_function(texts) if hasattr(model,'decision_function') else model.predict_proba(texts)
    ordered = np.sort(values, axis=1)
    score = ordered[:, -1] - ordered[:, -2] if method == 'margin' else ordered[:, -1]
    return pred, score

def metrics(y,pred,score,threshold):
    y=np.asarray(y); pred=np.asarray(pred)
    supported=y!='Unrelated'; accepted=(pred!='Unrelated') & (score>=threshold); correct=accepted & (y==pred)
    return dict(raw_accuracy=float(np.mean(y==pred)), suggestion_precision=float(correct.sum()/accepted.sum()) if accepted.any() else 0., correct_coverage=float(correct.sum()/supported.sum()) if supported.any() else float("nan"), supported_coverage=float((accepted & supported).sum()/supported.sum()) if supported.any() else float("nan"), unrelated_rejection=float((~accepted & ~supported).sum()/(~supported).sum()) if (~supported).any() else float("nan"), suggestions=int(accepted.sum()))

def main():
    train,val=load('train'),load('validation'); check_disjoint(train,val)
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'selection.json').unlink(missing_ok=True)
    cv=list(StratifiedGroupKFold(n_splits=4,shuffle=True,random_state=42).split(train.description,train.category,train.scenario_id))
    rows=[]
    for algorithm in ['svm','lr','nb']:
        for features in ['char','word','combined']:
            result=cross_validate(build(algorithm,features),train.description,train.category,cv=cv,scoring=['accuracy','f1_macro','precision_macro','recall_macro'],error_score='raise')
            row=dict(algorithm=algorithm,features=features,**{k:float(result['test_'+k].mean()) for k in ['accuracy','f1_macro','precision_macro','recall_macro']},f1_std=float(result['test_f1_macro'].std()),fit_seconds=float(result['fit_time'].mean()))
            rows.append(row); print(row,flush=True)
    ranking=pd.DataFrame(rows).sort_values(['f1_macro','accuracy'],ascending=False); ranking.to_csv(OUT/'model_comparison.csv',index=False)
    best=ranking.iloc[0]; model=build(best.algorithm,best.features).fit(train.description,train.category)
    rows=[]
    for method in ['max','margin']:
        pred,score=scores(model,val.description,method)
        thresholds=np.unique(np.r_[score, np.nextafter(score.max(),np.inf),score.min()-1e-6])
        rows.extend(dict(method=method,threshold=float(t),**metrics(val.category,pred,score,t)) for t in thresholds)
    table=pd.DataFrame(rows); table.to_csv(OUT/'threshold_comparison.csv',index=False)
    feasible=table[(table.suggestion_precision>=.95)&(table.unrelated_rejection>=.90)&(table.suggestions>0)]
    if feasible.empty:
        raise RuntimeError('No threshold meets precision and rejection targets; review validation results before deployment.')
    selected=feasible.sort_values(['correct_coverage','suggestion_precision','unrelated_rejection'],ascending=False).iloc[0]
    config=dict(algorithm=best.algorithm,features=best.features,method=selected.method,threshold=float(selected.threshold),score_type='decision_function' if hasattr(model,'decision_function') else 'predict_proba',validation=selected.to_dict())
    (OUT/'selection.json').write_text(json.dumps(config,indent=2),encoding='utf-8'); print(json.dumps(config,indent=2))
if __name__=='__main__': main()
