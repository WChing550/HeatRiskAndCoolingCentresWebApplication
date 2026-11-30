"""Bind supporting pages to an established venue branch, not merely a domain."""
import re
from urllib.parse import urlsplit,parse_qsl,urlencode

GENERIC={'the','and','kuala','lumpur','malaysia','www','com','my','shopping','mall','gallery','centre','center','cafe','café','coffee','library','perpustakaan'}
ROAD=re.compile(r'\b(?:jalan|jln|lorong|lrg|persiaran|lingkaran|lebuhraya|lebuh|medan|solok|street|road|avenue|boulevard|drive|lane)\b',re.I)
HOUSE=re.compile(r'^(?:no\.?\s*)?(\d+[a-z]?(?:[-/]\d+[a-z]?)*)$',re.I)
CONTACT_UNAVAILABLE='Not available'
CONTACT_POLICY='optional_if_unavailable_v1'
CONTACT_PLACEHOLDERS={'','n/a','n.a.','na','none','null','nil','not available','not provided','not collected','unavailable','no contact','no contact available'}
CONTACT_LEGACY=re.compile(r'^(?:(?:contact(?: number)?|phone(?: number)?|telephone(?: number)?) (?:is )?)?(?:not (?:provided|available|collected)|unavailable)(?: (?:in|from) openstreetmap)?[.]?$',re.I)

def contact_value(value):
    actual='' if value is None else str(value).strip()
    label=re.sub(r'\s+',' ',actual).lower()
    return CONTACT_UNAVAILABLE if label in CONTACT_PLACEHOLDERS or CONTACT_LEGACY.fullmatch(label) else actual

def contact_unavailable(value):
    return contact_value(value)==CONTACT_UNAVAILABLE

def words(value):
    text=str(value or '').lower()
    text=re.sub(r'\bjln\.?\b','jalan',text)
    text=re.sub(r'\blrg\.?\b','lorong',text)
    return set(re.findall(r'[^\W_]+',text))

def name_words(value):
    all_words=words(value)-{'the','and','kuala','lumpur','malaysia','www','com','my'}
    return all_words-GENERIC or all_words

def address_parts(value):
    parts=[p.strip() for p in re.split(r'[,\n]',str(value or '')) if p.strip()]
    street=next((i for i,p in enumerate(parts) if ROAD.search(p)),None)
    number=None
    if street is None:return {'street':parts[0] if parts else '', 'number':None}
    part=parts[street];road=ROAD.search(part)
    before=part[:road.start()].strip()
    match=HOUSE.fullmatch(before) if before else HOUSE.fullmatch(parts[street-1]) if street else None
    if match:number=match.group(1).lower()
    return {'street':part[road.start():], 'number':number}

def address_evidence(expected,lines):
    """Match a local street/postcode span; a leading house number is not a street."""
    parsed=address_parts(expected);street=parsed['street'];terms=words(street)
    post=re.search(r'\b\d{5}\b',str(expected))
    post=post.group() if post else None
    if isinstance(lines,str):lines=lines.splitlines()
    candidates=[]
    for i,line in enumerate(lines):
        if ROAD.search(street) and not ROAD.search(line):continue
        # Keep line/comma boundaries while checking house numbers. Stop once
        # the postcode is present so adjacent phone numbers do not become addresses.
        start=i-1 if i and HOUSE.fullmatch(lines[i-1].strip()) else i
        end=i+1
        while end<min(len(lines),i+4) and post and post not in '\n'.join(lines[start:end]):end+=1
        quote='\n'.join(lines[start:end])
        if len(quote)>900:continue
        seen=words(quote);ratio=len(terms&seen)/max(1,len(terms))
        numeric={t for t in terms if any(c.isdigit() for c in t)}
        street_ok=len(terms)>=2 and ratio>=.75 and numeric<=seen
        postcode_ok=not post or post in re.findall(r'\b\d{5}\b',quote)
        actual=address_parts(quote)
        number_conflict=bool(parsed['number'] and actual['number'] and parsed['number']!=actual['number'])
        candidates.append({'matched':street_ok and postcode_ok and not number_conflict,'street':street,
                           'postcode':post,'street_match':street_ok,'postcode_match':postcode_ok,
                           'number_conflict':number_conflict,'quote':re.sub(r'\s+',' ',quote).strip(),
                           'score':ratio+int(postcode_ok)-int(number_conflict)})
    return max(candidates,key=lambda c:(c['matched'],c['score'])) if candidates else {
        'matched':False,'street':street,'postcode':post,'street_match':False,'postcode_match':False,
        'number_conflict':False,'quote':'','score':0}

def source_key(value):
    u=urlsplit(value)
    host=(u.hostname or '').lower().removeprefix('www.')
    query=urlencode([(k,v) for k,v in parse_qsl(u.query,keep_blank_values=True) if not k.lower().startswith('utm_') and k.lower() not in {'gclid','fbclid'}])
    return host,(u.path.rstrip('/') or '/'),query

def same_site(a,b):
    return source_key(a)[0]==source_key(b)[0]

def connect_branch_evidence(docs):
    # A support page needs its own venue-name match and a real hyperlink chain
    # to an address/coordinate-matched page on the same website.
    anchors=[d for d in docs if d['identity_match']]
    for d in docs:
        d['identity_source_urls']=[d['url']] if d['identity_match'] else []
    for _ in range(2):
        changed=False
        for d in docs:
            if d['identity_match'] or not d.get('name_match') or d.get('branch_conflict'):continue
            dlinks={source_key(u) for u in d.get('linked_urls',[])}
            for parent in docs:
                if not parent['identity_match'] or not same_site(d['url'],parent['url']):continue
                plinks={source_key(u) for u in parent.get('linked_urls',[])}
                if source_key(d['url']) not in plinks and source_key(parent['url']) not in dlinks:continue
                proof=parent.get('identity_source_urls',[])
                if not any(a['url'] in proof for a in anchors):continue
                d.update(identity_match=True,match_level='linked_branch',identity_source_urls=proof,
                         identity_reason='Venue name matches; an actual same-site link connects this page to a branch with matching address/coordinates.')
                changed=True;break
        if not changed:break
    return docs

def contact_key(value):
    text=str(value).strip().lower()
    if '@' in text:
        found=re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',text)
        return text if found else None
    digits=re.sub(r'\D','',text)
    if not 7<=len(digits)<=15:return None
    return digits[2:] if digits.startswith('60') else digits[1:] if digits.startswith('0') else digits

def contact_matches(value,quote):
    expected=contact_key(value)
    if not expected:return False
    if '@' in expected:
        return expected in [s.lower() for s in re.findall(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',quote)]
    numbers=re.findall(r'\+?\d[\d\s().-]{5,}\d',quote)
    return expected in [contact_key(n) for n in numbers]
