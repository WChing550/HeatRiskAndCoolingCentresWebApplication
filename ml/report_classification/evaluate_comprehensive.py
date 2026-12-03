"""Evaluate the existing classifier without changing its model or threshold."""
import csv
import argparse
from pathlib import Path
from datetime import datetime
from collections import Counter
from sklearn.metrics import classification_report, confusion_matrix
from predict_report_category import predict_category, DECISION_THRESHOLD, VALID_CATEGORIES, MODEL_PATH, SCORE_METHOD

BASE = Path(__file__).resolve().parent
LABELS = ['Unsafe heat conditions', 'Cooling centre issue', 'Unrelated']

def metrics(rows):
    valid = [r for r in rows if r['expected_category'] in VALID_CATEGORIES]
    unrelated = [r for r in rows if r['expected_category'] == 'Unrelated']
    suggested = [r for r in rows if r['auto_suggest']]
    correct = sum(r['status'] == 'Correct suggestion' for r in rows)
    def ratio(a,b): return f'{a/b:.2%} ({a}/{b})' if b else 'N/A'
    return dict(samples=len(rows), raw_accuracy=ratio(sum(r['classification_correct'] for r in rows),len(rows)), suggestion_precision=ratio(correct,len(suggested)), supported_coverage=ratio(sum(r['auto_suggest'] for r in valid),len(valid)), correct_coverage=ratio(correct,len(valid)), unrelated_rejection=ratio(sum(not r['auto_suggest'] for r in unrelated),len(unrelated)), supported_no_suggestion=sum(not r['auto_suggest'] for r in valid), incorrect_suggestions=len(suggested)-correct)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dataset', choices=['comprehensive_test_cases.csv', 'supplementary_test_cases.csv'], default='comprehensive_test_cases.csv')
    args = parser.parse_args()
    with (BASE/'dataset'/args.dataset).open(encoding='utf-8-sig',newline='') as f:
        cases=list(csv.DictReader(f))
    rows=[]
    for r in cases:
        expected=r['expected_category']; desc=r['description'].strip()
        if expected not in LABELS or not desc: raise ValueError(f'Invalid case {r}')
        p=predict_category(desc); raw=p['category']; suggestion=p['suggested_category']; auto=p['auto_suggest']
        status=('Correct suggestion' if suggestion==expected else 'Incorrect suggestion') if auto else ('Correct rejection' if expected=='Unrelated' else 'No suggestion')
        reason='Suggested' if auto else ('Predicted unrelated' if raw=='Unrelated' else 'Below threshold')
        rows.append(dict(r,characters=len(desc),length_group='short (1-60)' if len(desc)<=60 else 'medium (61-150)' if len(desc)<=150 else 'long (151+)',predicted_category=raw,decision_score=p['decision_score'],decision_threshold=DECISION_THRESHOLD,auto_suggest=auto,suggested_category=suggestion or '',classification_correct=raw==expected,status=status,suggestion_reason=reason))
    out=BASE/'evaluation'/('supplementary_testing' if args.dataset.startswith('supplementary') else 'comprehensive_testing')/MODEL_PATH.stem/datetime.now().strftime('%Y%m%d_%H%M%S_%f');out.mkdir(parents=True)
    def write(name,data):
        with (out/name).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,fieldnames=list(data[0]));w.writeheader();w.writerows(data)
    write('predictions.csv',rows)
    groups=[dict(group='overall',value='all',**metrics(rows))]
    for key in ['language','length_group','test_type','expected_category']:
        for val in sorted({r[key] for r in rows}): groups.append(dict(group=key,value=val,**metrics([r for r in rows if r[key]==val])))
    write('metrics.csv',groups)
    y=[r['expected_category'] for r in rows]; pred=[r['predicted_category'] for r in rows]
    cm=confusion_matrix(y,pred,labels=LABELS)
    write('confusion_matrix.csv',[dict(actual=label,**dict(zip(LABELS,map(int,line)))) for label,line in zip(LABELS,cm)])
    report=classification_report(y,pred,labels=LABELS,zero_division=0)
    summary=f'Model: {MODEL_PATH.name}\nScore method: {SCORE_METHOD}\nThreshold: {DECISION_THRESHOLD}\nDistinct scenarios: {len(set(r["scenario_id"] for r in rows))}\n'+ '\n'.join(f'{k}: {v}' for k,v in metrics(rows).items())+'\n\nRaw classification report:\n'+report+'\nOutcomes: '+str(dict(Counter(r['status'] for r in rows)))
    (out/'summary.txt').write_text(summary,encoding='utf-8');print(summary);print('Saved to:',out)
if __name__=='__main__': main()
