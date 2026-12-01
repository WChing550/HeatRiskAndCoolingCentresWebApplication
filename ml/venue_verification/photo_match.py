"""Conservative online-reference matching; no claim of image authenticity.

Exact/pHash matches or ORB keypoints with a RANSAC homography are required.
A plausible-looking photo or a valid image MIME type never counts as a pass.
"""
import base64,hashlib,io
import cv2
import numpy as np
from PIL import Image,ImageOps
cv2.setNumThreads(2)

def decode(item):
    data=base64.b64decode(item.get('data_base64',''),validate=True)
    with Image.open(io.BytesIO(data)) as im:
        if im.width<120 or im.height<120 or im.width*im.height>30_000_000:raise ValueError('Photo dimensions are unsupported')
        im=ImageOps.exif_transpose(im).convert('RGB');im.thumbnail((1100,1100));pixels=np.asarray(im)
    gray=cv2.cvtColor(pixels,cv2.COLOR_RGB2GRAY)
    if float(gray.std())<8:raise ValueError('Photo has too little visual information to verify')
    small=cv2.resize(gray,(32,32)).astype(np.float32);dct=cv2.dct(small)[:8,:8];fingerprint=dct>np.median(dct.ravel()[1:])
    kp,des=cv2.ORB_create(nfeatures=1800).detectAndCompute(gray,None)
    return {'sha':hashlib.sha256(data).hexdigest(),'gray':gray,'hash':fingerprint,'kp':kp,'des':des}

def pair(a,b):
    if a['sha']==b['sha']:return {'matched':True,'method':'Exact online image match'}
    distance=int(np.count_nonzero(a['hash']!=b['hash']))
    if distance<=4:return {'matched':True,'method':'Perceptual image match','hash_distance':distance}
    if a['des'] is None or b['des'] is None:return {'matched':False}
    pairs=cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(a['des'],b['des'],k=2)
    good=[x[0] for x in pairs if len(x)==2 and x[0].distance<.72*x[1].distance]
    if len(good)<16:return {'matched':False}
    src=np.float32([a['kp'][m.queryIdx].pt for m in good]).reshape(-1,1,2);dst=np.float32([b['kp'][m.trainIdx].pt for m in good]).reshape(-1,1,2)
    homography,mask=cv2.findHomography(src,dst,cv2.RANSAC,4.0)
    if homography is None or mask is None:return {'matched':False}
    inliers=int(mask.sum());points=src[mask.ravel().astype(bool)].reshape(-1,2)
    area=cv2.contourArea(cv2.convexHull(points)) if len(points)>=3 else 0
    coverage=area/(a['gray'].shape[0]*a['gray'].shape[1])
    passed=inliers>=14 and inliers/len(good)>=.55 and coverage>=.10
    return {'matched':passed,'method':'ORB features + RANSAC geometric match','inliers':inliers,'inlier_ratio':round(inliers/len(good),3),'coverage':round(coverage,3)}

def verify_photos(payload):
    refs=[]
    for item in payload.get('references',[])[:8]:
        try:refs.append((item,decode(item)))
        except Exception:pass
    checks=[]
    for i,item in enumerate(payload.get('targets',[])[:10]):
        check={'key':'photo_'+str(i+1),'label':'Photo '+str(i+1),'url':item.get('url'),'status':'unconfirmed','reason':'No reliable online visual match was found.','evidence':[]}
        try:
            target=decode(item)
            for reference,image in refs:
                match=pair(target,image)
                if match.get('matched'):
                    check.update(status='matched',reason='Visual match found on a source associated with this venue.',method=match['method'],metrics=match)
                    check['evidence']=[{'url':reference.get('source_url') or reference['url'],'image_url':reference['url'],'quote':'Online reference image'}];break
        except Exception as e:check['reason']=item.get('error') or str(e)
        checks.append(check)
    return {'key':'photos','label':'Photos','status':'matched' if checks and all(c['status']=='matched' for c in checks) else 'missing' if not checks else 'unconfirmed',
      'value':len(checks),'reason':'Every uploaded/imported photo needs an online visual match.' if any(c['status']!='matched' for c in checks) or not checks else 'All photos matched online reference images.',
      'items':checks,'method':'Perceptual hash / ORB + RANSAC image processing'}
