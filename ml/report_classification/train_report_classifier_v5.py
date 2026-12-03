"""Train selected V5 candidate without touching the active V2 model."""
import json
import joblib
from compare_report_classifier_v5 import BASE, OUT, load, check_disjoint, build

def main():
    config=json.loads((OUT/'selection.json').read_text(encoding='utf-8'))
    train,val=load('train'),load('validation'); check_disjoint(train,val)
    model=build(config['algorithm'],config['features']).fit(train.description,train.category)
    directory=BASE/'models'; directory.mkdir(exist_ok=True)
    path=directory/'report_category_model_v5.joblib'
    joblib.dump({'model':model,'threshold':config['threshold'],'version':'v5','method':config['method'],'score_type':config['score_type']},path)
    print('Candidate saved:',path,'\nActive V2 model unchanged.')
if __name__=='__main__': main()
