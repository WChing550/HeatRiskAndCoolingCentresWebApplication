"""Evaluate frozen V5 on final test only; no threshold tuning."""
import os
from pathlib import Path
from datetime import datetime
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from sklearn.metrics import classification_report, ConfusionMatrixDisplay, confusion_matrix
from compare_report_classifier_v5 import BASE, load, check_disjoint, metrics
os.environ['HEATSAFE_REPORT_MODEL']=str(BASE/'models'/'report_category_model_v5.joblib')
from predict_report_category import predict_category, DECISION_THRESHOLD, MODEL_PATH, SCORE_METHOD

def main():
    test=load('test'); check_disjoint(load('train'),test); check_disjoint(load('validation'),test)
    results=pd.DataFrame([predict_category(s) for s in test.description]); data=pd.concat([test,results.rename(columns={'category':'predicted_category'})],axis=1)
    out=BASE/'evaluation'/'final_testing'/MODEL_PATH.stem/datetime.now().strftime('%Y%m%d_%H%M%S_%f'); out.mkdir(parents=True)
    data.to_csv(out/'predictions.csv',index=False,encoding='utf-8-sig')
    groups=[dict(group='overall',value='all',**metrics(data.category,data.predicted_category,data.decision_score,DECISION_THRESHOLD))]
    for lang,g in data.groupby('language'):
        groups.append(dict(group='language',value=lang,**metrics(g.category,g.predicted_category,g.decision_score,DECISION_THRESHOLD)))
    pd.DataFrame(groups).to_csv(out/'metrics.csv',index=False)
    labels=sorted(test.category.unique())
    pd.DataFrame(confusion_matrix(data.category,data.predicted_category,labels=labels),index=labels,columns=labels).to_csv(out/'confusion_matrix.csv')
    report=classification_report(data.category,data.predicted_category,zero_division=0)
    summary=f'Model: {MODEL_PATH.name}\nScore method: {SCORE_METHOD}\nThreshold: {DECISION_THRESHOLD}\nScenarios: {test.scenario_id.nunique()}\n'+str(groups[0])+'\n'+report
    (out/'summary.txt').write_text(summary,encoding='utf-8'); print(summary)
    ConfusionMatrixDisplay.from_predictions(data.category,data.predicted_category,xticks_rotation=30); plt.tight_layout(); plt.savefig(out/'confusion_matrix.png',dpi=180); plt.close(); print(out)
if __name__=='__main__': main()
