import React, {useState} from 'react';
import {Building2} from 'lucide-react';
export default function CentreCover({src}) { const [failed,setFailed]=useState(false); return src && !failed ? <img src={src} alt="" loading="lazy" onError={()=>setFailed(true)}/> : <span className="hs-image-fallback" role="img" aria-label="Photo unavailable"><Building2 size={30}/></span>; }
