"""Exact factual normalisation supporting the semantic NLI checks."""
import re

DAYS=[r'monday|mon|mo',r'tuesday|tue|tu',r'wednesday|wed|we',r'thursday|thu|th',r'friday|fri|fr',r'saturday|sat|sa',r'sunday|sun|su']
def days(value):
    text=str(value).lower()
    if re.search(r'\bdaily\b|\bevery\s*day\b|\b7\s*days\b',text):return set(range(7))
    found={i for i,p in enumerate(DAYS) if re.search(r'\b(?:'+p+r')\b',text)}
    for a,pa in enumerate(DAYS):
        for b,pb in enumerate(DAYS):
            if re.search(r'\b(?:'+pa+r')\s*(?:-|–|—|to)\s*(?:'+pb+r')\b',text):
                i=a
                for _ in range(7):
                    found.add(i)
                    if i==b:break
                    i=(i+1)%7
    if 'weekdays' in text:found|=set(range(5))
    if 'weekend' in text:found|={5,6}
    return found

def ranges(value):
    result=set()
    pattern=r'(?<!\d)(\d{1,2})(?::([0-5]\d))?\s*([ap]\.?m\.?)?\s*(?:-|–|—|to|until|till)\s*(\d{1,2})(?::([0-5]\d))?\s*([ap]\.?m\.?)?(?!\d)'
    for m in re.finditer(pattern,str(value),re.I):
        h1,minute1,marker1,h2,minute2,marker2=m.groups();h1,h2=int(h1),int(h2)
        if h1>24 or h2>24:continue
        if not any([minute1,minute2,marker1,marker2]) and h2<=12:continue
        def clock(hour,minute,marker):
            if marker:
                if not 1<=hour<=12:return None
                hour=hour%12+(12 if marker.lower().startswith('p') else 0)
            return hour*60+int(minute or 0)
        a,b=clock(h1,minute1,marker1),clock(h2,minute2,marker2)
        if a is not None and b is not None and a!=b:result.add((a,b))
    return result

def schedule_matches(value,evidence):
    if re.search(r'closed|not open|except|excluding|ditutup',evidence,re.I):return False
    expected,actual=ranges(value),ranges(evidence)
    needed,available=days(value),days(evidence)
    return bool(expected) and expected<=actual and (not needed or needed<=available)
