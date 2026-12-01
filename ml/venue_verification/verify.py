"""Extract external venue profiles and match pages to a venue with pretrained NLI.

Network/TLS/image validation is done by Node. This model does not certify air
conditioning, admission rules, photograph authenticity or on-site conditions.
"""
import argparse
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import urljoin,urlparse
from evidence_links import words,name_words,connect_branch_evidence,contact_matches,address_evidence,contact_value,contact_unavailable,CONTACT_UNAVAILABLE,CONTACT_POLICY

MODEL_ID="MoritzLaurer/multilingual-MiniLMv2-L6-mnli-xnli"
MODEL_DIR=Path(__file__).resolve().parent/"model"
VERSION="field-review-v3"
THRESHOLD=.80

def norm(value):
    return re.sub(r"\s+"," ",str(value or "")).strip()

def tokens(value):
    return words(value)-{"the","and","kuala","lumpur","malaysia","www","com","my"}

def coverage(name,text):
    significant=name_words(name)
    return len(significant&tokens(text))/max(1,len(significant))

def near(a,b):
    try:
        x,y=math.radians(float(a[0])),math.radians(float(b[0]))
        h=math.sin((y-x)/2)**2+math.cos(x)*math.cos(y)*math.sin(math.radians(float(b[1])-float(a[1]))/2)**2
        return 12742000*math.asin(min(1,math.sqrt(h)))<=200
    except (TypeError,ValueError,IndexError):
        return False

def objects(value):
    if isinstance(value,list):
        for item in value:
            yield from objects(item)
    elif isinstance(value,dict):
        yield value
        for key in ["@graph","location","department","subOrganization","mainEntity"]:
            if key in value:
                yield from objects(value[key])

def address_text(value):
    if isinstance(value,str):
        return norm(value)
    if isinstance(value,dict):
        return ", ".join(norm(value.get(k)) for k in ["streetAddress","addressLocality","postalCode","addressRegion","addressCountry"] if value.get(k))
    return ""

def parse_document(source,venue):
    from bs4 import BeautifulSoup
    soup=BeautifulSoup(source["html"],"html.parser")
    title=norm(soup.title.get_text() if soup.title else "")
    entities=[]
    for script in soup.find_all("script",type="application/ld+json"):
        try:
            entities.extend(objects(json.loads(script.string or script.get_text())))
        except (ValueError,TypeError):
            pass
    related=[]
    for a in soup.select("a[href]"):
        url=urljoin(source["url"],a.get("href",""))
        if urlparse(url).netloc!=urlparse(source["url"]).netloc:
            continue
        if re.search(r"contact|visit|location|facilit|about|opening|hours|branch|faq",url+" "+a.get_text(),re.I):
            if url not in related and not re.search(r"\.(pdf|jpg|png|zip)(?:[?#]|$)",url,re.I):
                related.append(url)
    related.sort(key=lambda u: next((i for i,word in enumerate(['contact','opening','hours','location','visit','facilit','faq','about']) if word in u.lower()),99))
    phones=[norm(a.get("href","")[4:].split(';')[0]) for a in soup.select('a[href^="tel:"]')]
    emails=[norm(a.get('href','')[7:].split('?')[0]) for a in soup.select('a[href^="mailto:"]')]
    for element in soup.select("title,script,style,nav,form,.comments,.testimonials,[itemprop='review']"):
        element.decompose()
    lines=[norm(line) for line in soup.get_text("\n",strip=True).splitlines() if norm(line)]
    # A contact may be plain labelled text rather than a clickable tel/mailto.
    for line in lines:
        if re.search(r'\b(?:telephone|tel|phone|contact)\b|(?:^|\s)T\s*:',line,re.I):
            for phone in re.findall(r'\+?\d[\d ()-]{5,}\d',line):
                if 7<=len(re.sub(r'\D','',phone))<=15 and phone not in phones:phones.append(phone)
        if re.search(r'\b(?:e-?mail|contact)\b',line,re.I):
            for email in re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',line):
                if email not in emails:emails.append(email)
    text=norm(" ".join(lines))[:160000]
    name_match=coverage(venue["name"],title+" "+text)>=.75
    current_address=venue.get("address","")
    address_check=address_evidence(current_address,lines);postcode=re.search(r"\b\d{5}\b",current_address)
    address_match=address_check['matched']
    candidates=[];entity_conflict=False
    for entity in entities:
        types=entity.get('@type',[]);types=[types] if isinstance(types,str) else types
        types={str(t).rsplit('/',1)[-1] for t in types}
        # A contact WebPage is not the physical venue, even when its title contains the name.
        if types & {'WebPage','ContactPage','AboutPage','WebSite','Article','BreadcrumbList','ImageObject'}:
            continue
        if not entity.get('address') and not entity.get('geo'):
            continue
        if coverage(venue["name"],entity.get("name"))<.75:
            continue
        geo=entity.get("geo") or {}
        has_geo=isinstance(geo,dict) and geo.get("latitude") is not None and geo.get("longitude") is not None
        close=has_geo and near([venue["latitude"],venue["longitude"]],[geo.get("latitude"),geo.get("longitude")])
        if has_geo and not close:
            entity_conflict=True
            continue
        entity_addr=address_text(entity.get("address"))
        entity_post=re.search(r"\b\d{5}\b",entity_addr)
        if not close and postcode and entity_post and postcode.group()!=entity_post.group():
            entity_conflict=True
            continue
        candidates.append((2 if close else 1,entity))
    matched=max(candidates,key=lambda pair:pair[0])[1] if candidates else None
    profile={}
    if matched:
        if matched.get("name"):
            profile["name"]=norm(matched["name"])[:180]
        a=address_text(matched.get("address"))
        if a:
            profile["address"]=a[:1500]
        hours=matched.get("openingHours")
        if isinstance(hours,(str,list)):
            profile["operating_hours"]=norm("; ".join(hours) if isinstance(hours,list) else hours)[:180]
        elif matched.get("openingHoursSpecification"):
            values=[]
            for h in objects(matched["openingHoursSpecification"]):
                if h.get("opens") and h.get("closes"):
                    days=h.get("dayOfWeek",[]);days=[days] if isinstance(days,str) else days
                    values.append(",".join(str(d).rsplit("/",1)[-1] for d in days)+" "+str(h["opens"])+"-"+str(h["closes"]))
            if values:
                profile["operating_hours"]="; ".join(values)[:180]
        for key,target,limit in [("telephone","contact",100),("description","description",600)]:
            if isinstance(matched.get(key),str):
                profile[target]=norm(matched[key])[:limit]
        if isinstance(matched.get('telephone'),str):phones.append(norm(matched['telephone']))
        if isinstance(matched.get('email'),str):emails.append(norm(matched['email']))
    if "address" not in profile:
        for index,line in enumerate(lines):
            window=" ".join(lines[max(0,index-1):index+2])
            if re.search(r"\b\d{5}\b",window) and re.search(r"jalan|lorong|persiaran|street|road",window,re.I) and len(window)<450:
                profile["address"]=re.sub(r'^(?:contact us\s*)?(?:mall address\s*|address\s*|location\s*)','',window,flags=re.I)
                break
    if "operating_hours" not in profile:
        for index,line in enumerate(lines):
            if re.search(r"opening hours|business hours|operating hours|waktu operasi",line,re.I):
                window=" ".join(lines[index:index+6])
                context=" ".join(lines[max(0,index-8):index+6])
                if re.search(r'\b(?:bus|monorail|rail|train|transit|MRT|LRT|parking|carpark|rapidkl)\b',context,re.I):
                    continue
                if re.search(r"\d{1,2}(?::\d{2}|\s*[ap]m)",window,re.I):
                    profile["operating_hours"]=window[:180]
                    break
    if "contact" not in profile and phones:
        profile["contact"]=phones[0][:100]
    if "contact" not in profile and emails:profile['contact']=emails[0][:100]
    if "description" not in profile:
        desc=soup.find("meta",attrs={"name":"description"})
        if desc and desc.get("content"):
            profile["description"]=norm(desc["content"])[:600]
    geo_match=any(score==2 for score,_ in candidates)
    # Missing address is different from a contradictory branch address.
    posts=set(re.findall(r"\b\d{5}\b",text))
    wrong_branch=name_match and not geo_match and bool(postcode) and bool(posts) and postcode.group() not in posts and not matched
    entity_address=address_text(matched.get('address')) if matched else ''
    entity_address_match=address_evidence(current_address,[entity_address])['matched'] if entity_address else False
    branch_match=geo_match or address_match or entity_address_match
    identity=name_match and branch_match and not wrong_branch
    reason="Venue name and branch address/coordinates match"
    if not identity:
        if not name_match:reason="The page did not establish the stored centre name."
        elif wrong_branch:reason="The page contains a different postcode/branch."
        elif address_check['number_conflict']:reason="The street address contains a different building/house number."
        elif not address_check['street_match']:reason="The page did not confirm the street: "+address_check['street']
        elif not address_check['postcode_match']:reason="The street was found, but the same address section did not confirm postcode "+str(address_check['postcode'])+"."
        else:reason="Venue name matches but branch address/coordinates are not established."
    excerpt=title+". "+" ".join([line for line in lines if coverage(venue["name"],line)>=.75][:4])
    if matched:
        excerpt+=". "+norm(matched.get("name"))+". "+address_text(matched.get("address"))
    if len(excerpt)<40:
        excerpt+=". "+text[:500]
    return {"url":source["url"],"title":title,"fetched_at":source["fetched_at"],"sha256":source["sha256"],
            "identity_match":identity,"name_match":name_match,"branch_conflict":bool(not identity and (wrong_branch or entity_conflict)),"match_level":"branch" if identity else "unmatched",
            "identity_reason":reason,"address_check":address_check,
            "profile":{k:v for k,v in profile.items() if k!="description"},"contacts":phones+emails,"related_urls":related[:3],"excerpt":norm(excerpt)[:1400]}

def load_model(download=False):
    os.environ["USE_TF"]="0";os.environ["USE_TORCH"]="1"
    import torch
    from transformers import AutoTokenizer,AutoModelForSequenceClassification
    torch.set_num_threads(max(1,min(2,os.cpu_count() or 1)))
    origin=MODEL_ID if download else str(MODEL_DIR)
    cache=os.environ.get("VENUE_MODEL_CACHE") or str(Path(tempfile.gettempdir())/"heatsafe-venue-model-cache")
    tokenizer=AutoTokenizer.from_pretrained(origin,local_files_only=not download,trust_remote_code=False,cache_dir=cache,use_fast=False)
    model=AutoModelForSequenceClassification.from_pretrained(origin,local_files_only=not download,trust_remote_code=False,cache_dir=cache,use_safetensors=True)
    model.eval()
    if download:
        MODEL_DIR.mkdir(parents=True,exist_ok=True);tokenizer.save_pretrained(MODEL_DIR);model.save_pretrained(MODEL_DIR,safe_serialization=True)
        (MODEL_DIR/"venue-model.json").write_text(json.dumps({"model":MODEL_ID,"version":VERSION}),encoding="utf8")
    return tokenizer,model

FIELD_LABELS={'name':'Name','address':'Address','operating_hours':'Opening hours','contact':'Contact'}

def document(source,venue):
    from bs4 import BeautifulSoup
    doc=parse_document(source,venue)
    soup=BeautifulSoup(source['html'],'html.parser')
    linked=[]
    for a in soup.select('a[href]'):
        url=urljoin(source['url'],a.get('href','')).split('#')[0]
        if url.startswith('https://') and url not in linked:linked.append(url)
    doc['linked_urls']=linked[:250]
    for e in soup.select("script,style,nav,form,.comments,[itemprop='review']"):e.decompose()
    lines=[norm(t) for t in soup.get_text('\n',strip=True).splitlines() if norm(t)]
    doc['lines']=[]
    size=0
    for line in lines:
        clipped=line[:1000]
        if size+len(clipped)>100000:break
        doc['lines'].append(clipped);size+=len(clipped)
    for contact in doc.get('contacts',[]):
        line='Contact: '+contact
        if line not in doc['lines']:doc['lines'].append(line)
    if doc['profile'].get('contact') and 'Contact: '+doc['profile']['contact'] not in doc['lines']:doc['lines'].append('Contact: '+doc['profile']['contact'])
    doc['profile'].pop('description',None)
    # Photo reference pages use the requested one-word name rule. This flag is
    # deliberately separate from the branch identity used by all text checks.
    # Match complete words in readable text/title, not substrings in URLs or JS.
    photo_terms={word for word in words(venue.get('name')) if any(c.isalpha() for c in word)}
    photo_words=sorted(photo_terms & words(doc['title']+' '+' '.join(doc['lines'])))
    doc['photo_name_match']=bool(photo_words)
    doc['photo_name_words']=photo_words
    doc['photo_source_rule']='one_name_word_v1'
    images=[]
    for tag in soup.select('meta[property="og:image"],meta[name="twitter:image"],img[src],img[data-src]'):
        value=tag.get('content') or tag.get('data-src') or tag.get('src')
        if not value:continue
        url=urljoin(source['url'],value)
        if url.startswith('https://') and not re.search(r'logo|icon|sprite|avatar|pixel|tracking|\.svg(?:[?#]|$)',url,re.I) and url not in images:images.append(url)
    doc['image_urls']=images[:5]
    related=[]
    for tag in BeautifulSoup(source['html'],'html.parser').select('a[href]'):
        url=urljoin(source['url'],tag.get('href',''))
        if urlparse(url).netloc==urlparse(source['url']).netloc and re.search(r'contact|opening|hours|facilit|amenit|service|visit|location|faq|about',url+' '+tag.get_text(),re.I) and url not in related and not re.search(r'\.(pdf|jpe?g|png|zip)(?:[?#]|$)',url,re.I):related.append(url)
    order=['contact','opening','hours','facilit','amenit','service','visit','location','faq','about']
    related.sort(key=lambda u:next((i for i,w in enumerate(order) if w in u.lower()),99))
    doc['related_urls']=related[:8]
    return doc

def target_missing(field,value):
    if field=='contact':return contact_unavailable(value)
    return not value or isinstance(value,str) and bool(re.search(r'not provided|not collected|not available|^unavailable$',value,re.I))

def phone_digits(value):
    digits=re.sub(r'\D','',str(value));return digits[2:] if digits.startswith('60') else digits[1:] if digits.startswith('0') else digits

def match_sources(payload,tokenizer,model):
    import torch
    from field_normalise import schedule_matches
    venue=payload['venue'];docs=connect_branch_evidence([document(s,venue) for s in payload.get('sources',[])[:8]])
    labels={str(v).lower():int(k) for k,v in model.config.id2label.items()}
    target={k:v for k,v in venue.items() if k not in ['description','facilities','status']}
    target['contact']=contact_value(target.get('contact'))
    for doc in docs:
        if not doc['identity_match']:continue
        for field in ['name','address','operating_hours','contact']:
            if target_missing(field,target.get(field)) and doc['profile'].get(field):target[field]=doc['profile'][field]
    checks=[]
    def nli(premise,hypothesis):
        encoded=tokenizer(premise,hypothesis,truncation='only_first',max_length=384,return_tensors='pt')
        with torch.inference_mode():values=model(**encoded).logits.softmax(dim=-1)[0].tolist()
        return {name:round(values[index],6) for name,index in labels.items()}
    for field in ['name','address','operating_hours','contact']:
        value=target.get(field);items=[value]
        if field=='contact':
            value=contact_value(value);target['contact']=value;items=[value]
            if contact_unavailable(value):
                checks.append({'key':'contact','label':'Contact','value':CONTACT_UNAVAILABLE,'status':'not_applicable','required':False,'evidence':[],'reason':'No contact was provided or found in matching source pages. Contact verification is not required.'})
                continue
        check={'key':field,'label':FIELD_LABELS[field],'value':value,'status':'missing' if target_missing(field,value) else 'unconfirmed','evidence':[],'reason':'Missing '+FIELD_LABELS[field].lower() if target_missing(field,value) else 'No matching online evidence found.'}
        if check['status']!='missing':check['reason']='No matching '+FIELD_LABELS[field].lower()+' was found in readable pages for this centre/branch.' if any(d['identity_match'] for d in docs) else 'The readable pages did not establish the correct centre and branch.' if docs else 'No source webpage could be read.'
        if check['status']=='missing':checks.append(check);continue
        matched_items=[]
        for item in items:
            support=[];conflict=[]
            for doc in docs:
                if field not in ['name','address'] and not doc['identity_match']:continue
                if field=='name' and not doc['identity_match']:continue
                if field=='address' and not doc['identity_match']:continue
                lines=doc['lines']
                if field=='contact':
                    found=[line for line in lines if contact_matches(item,line)]
                    if not found:continue
                    claim=venue['name']+' can be contacted at '+str(item)+'.'
                elif field=='operating_hours':
                    found=[]
                    for i,line in enumerate(lines):
                        if re.search(r'opening|operating|business hours|waktu|daily|monday|tuesday|wednesday|thursday|friday|saturday|sunday',line,re.I) and not re.search(r'\b(?:bus|monorail|train|transit|MRT|LRT|parking|carpark)\b',' '.join(lines[max(0,i-6):i+4]),re.I):found.append(' '.join(lines[max(0,i-1):i+3]))
                    if doc['profile'].get('operating_hours'):found.insert(0,doc['profile']['operating_hours'])
                    claim=venue['name']+' is open to visitors during these hours: '+str(item)+'.'
                elif field=='address':
                    found=[doc['profile'].get('address') or doc['excerpt']];postcode=re.search(r'\b\d{5}\b',str(item))
                    if postcode:found+=[' '.join(lines[max(0,i-1):i+2]) for i,line in enumerate(lines) if postcode.group() in line]
                    claim=venue['name']+' is located at '+str(item)+'.'
                else:found=[doc['excerpt']];claim='This information describes '+str(item)+'.'
                for quote in found[:5]:
                    premise=norm(doc['title']+'. '+quote)[:1500];scores=nli(premise,claim)
                    evidence={'url':doc['url'],'quote':norm(quote)[:650],'scores':scores}
                    exact_hours=field=='operating_hours' and schedule_matches(str(item),quote)
                    if exact_hours:evidence={'url':doc['url'],'quote':norm(quote)[:650],'method':'Normalised day/time notation'}
                    exact_contact=field=='contact' and contact_matches(item,quote)
                    if exact_contact:evidence={'url':doc['url'],'quote':norm(quote)[:650],'method':'Normalised telephone/email match'}
                    if doc.get('match_level')=='linked_branch':evidence['identity_source_urls']=doc.get('identity_source_urls',[])
                    if exact_hours or exact_contact or scores['entailment']>=THRESHOLD and scores['contradiction']<.5:support.append(evidence)
                    elif scores['contradiction']>=.85:conflict.append(evidence)
            if support and not conflict:matched_items.append(str(item));check['evidence'].append(max(support,key=lambda e:(bool(e.get('method')),e.get('scores',{}).get('entailment',0))))
            if conflict:check['conflicting_evidence']=conflict[:2]
        if len(matched_items)==len(items):check.update(status='matched',reason='Matches online source evidence.')
        elif check.get('conflicting_evidence'):check.update(status='conflict',reason='Online sources contradict this value.')
        checks.append(check)
    from photo_match import verify_photos
    photos=verify_photos(payload.get('images',{}));checks.append(photos)
    contact_required=not contact_unavailable(target.get('contact'))
    accepted=lambda c:c['status']=='matched' or c['key']=='contact' and not contact_required and c['status']=='not_applicable'
    passed=all(accepted(c) for c in checks)
    public_docs=[{k:d[k] for k in ['url','title','identity_match','identity_reason','address_check','match_level','identity_source_urls','photo_name_match','photo_name_words','photo_source_rule','fetched_at','sha256','profile','image_urls'] if k in d} for d in docs]
    return {'mode':'field_review_v3','contact_policy':CONTACT_POLICY,'contact_required':contact_required,'required_check_count':5 if contact_required else 4,'model':MODEL_ID,'model_executed':True,'status':'passed' if passed else 'insufficient','candidate':target,'checks':checks,'sources':public_docs,
      'reasons':[] if passed else [c['label']+': '+c.get('reason','not confirmed') for c in checks if not accepted(c)]}

def main():
    parser=argparse.ArgumentParser();parser.add_argument("mode",choices=["setup","inspect","parse","check"]);args=parser.parse_args()
    if args.mode=="inspect":
        print(json.dumps({"ready":(MODEL_DIR/"venue-model.json").exists(),"model":MODEL_ID,"mode":"field_review_v3"}));return
    if args.mode=="parse":
        payload=json.load(sys.stdin);print(json.dumps({"sources":connect_branch_evidence([document(s,payload["venue"]) for s in payload.get("sources",[])[:8]])},ensure_ascii=False));return
    tokenizer,model=load_model(args.mode=="setup")
    if args.mode=="setup":
        print(json.dumps({"ready":True,"model":MODEL_ID,"directory":str(MODEL_DIR)}))
    else:
        print(json.dumps(match_sources(json.load(sys.stdin),tokenizer,model),ensure_ascii=False))

if __name__=="__main__":
    try:
        main()
    except Exception as cause:
        print(json.dumps({"error":str(cause)},ensure_ascii=False),file=sys.stderr);sys.exit(1)
