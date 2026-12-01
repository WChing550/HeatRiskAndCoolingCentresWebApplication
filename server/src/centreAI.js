import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import {pool} from './db.js';
import {fetchPublic,fetchEvidence,apiJSON,licensedPhoto,tidy,parseSourceLinks} from './centreSources.js';
import {discoverWebSources,usableWebURL} from './centreSearch.js';
import {savedPhotos,validateImage,resolvePhotoOrder,parseCentreAccess} from './centrePhotos.js';
import {CONTACT_POLICY,CONTACT_UNAVAILABLE,contactValue,contactUnavailable} from './centreContact.js';

const here=path.dirname(fileURLToPath(import.meta.url)),server=path.resolve(here,'..');
const script=path.resolve(server,'../ml/venue_verification/verify.py'),modelFile=path.resolve(server,'../ml/venue_verification/model/venue-model.json');
const uploadRoot=path.resolve(server,process.env.UPLOAD_DIR||'uploads');
const MODE='field_review_v3',MODEL='MoritzLaurer/multilingual-MiniLMv2-L6-mnli-xnli';
const REQUIRED=['name','address','operating_hours','contact','photos'];
const error=(message,status=400)=>Object.assign(new Error(message),{status});
export const profileBasis=c=>({name:String(c.name||''),address:String(c.address||''),latitude:Number(c.latitude),longitude:Number(c.longitude),operating_hours:String(c.operating_hours||''),contact:contactValue(c.contact),image_urls:savedPhotos(c),ai_source_urls:c.ai_source_urls||[]});
const versions=sources=>Object.fromEntries(sources.map(s=>[s.external_id,s.snapshot_hash+(s.missing_since?'|missing':'')]).sort((a,b)=>a[0].localeCompare(b[0])));
async function context(db,id,lock=false){const row=(await db.query(`SELECT * FROM cooling_centres WHERE id=$1${lock?' FOR UPDATE':''}`,[id])).rows[0];if(!row)throw error('Centre not found.',404);const sources=(await db.query(`SELECT * FROM centre_sync_sources WHERE centre_id=$1 ORDER BY external_id${lock?' FOR SHARE':''}`,[id])).rows;return {row,sources,basis:profileBasis(row),versions:versions(sources)};}
export function runNLI(payload,{mode='check',python=process.env.VENUE_PYTHON_BIN||'python'}={}){
  return new Promise((resolve,reject)=>{const child=spawn(python,[script,mode],{cwd:server,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONUTF8:'1',TOKENIZERS_PARALLELISM:'false',HF_HUB_DISABLE_TELEMETRY:'1'}});let out='',stderr='';const timer=setTimeout(()=>child.kill(),300000);
    child.stdout.on('data',s=>{out+=s;if(out.length>2500000)child.kill();});child.stderr.on('data',s=>{stderr=(stderr+s).slice(-5000);});child.on('error',cause=>{clearTimeout(timer);reject(error('Venue AI Python could not start. Check VENUE_PYTHON_BIN. '+cause.message,503));});child.on('close',code=>{clearTimeout(timer);if(code!==0)return reject(error('AI/image-processing dependencies or model could not run. '+stderr.slice(-1400),503));try{resolve(JSON.parse(out));}catch{reject(error('AI returned an invalid report.',503));}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(payload));});
}
const missing=v=>v==null||v===''||typeof v==='string'&&/not provided|not collected|not available|^unavailable$/i.test(v);
export async function readCentreImage(url,{fetcher=fetchPublic,root=uploadRoot}={}){
  let bytes;
  if(url.startsWith('/uploads/')){
    if(!/^\/uploads\/[A-Za-z0-9._-]+$/.test(url))throw error('Stored photo path is unsupported.');
    try{const file=await fs.realpath(path.join(root,url.slice(9))),base=await fs.realpath(root);if(!file.startsWith(base+path.sep))throw error('Photo path is outside uploads.');const stat=await fs.stat(file);if(stat.size>5*1024*1024)throw error('Photo exceeds 5 MB.');bytes=await fs.readFile(file);}
    catch(cause){if(cause.code!=='ENOENT')throw cause;const base=process.env.VENUE_PUBLIC_API_URL;
      if(!base)throw Object.assign(error('Uploaded photo is not available on this worker. Run verification on the API server, or configure VENUE_PUBLIC_API_URL for cloud verification.',503),{code:'UPLOAD_UNAVAILABLE'});
      const origin=new URL(base);if(origin.protocol!=='https:')throw error('VENUE_PUBLIC_API_URL must use HTTPS.');return readCentreImage(new URL(url,origin).href,{fetcher,root});}
  }
  else{const parsed=new URL(url);const r=await fetcher(url,{domains:[parsed.hostname],maxBytes:5*1024*1024});if(r.status!==200||!/^image\/(jpeg|png|webp)\b/i.test(r.contentType))throw error('Online picture is unavailable or has an unsupported type.');bytes=r.bytes;}
  if(!Buffer.isBuffer(bytes))throw error('Picture data was not returned.');return {url,data_base64:bytes.toString('base64')};
}
export function createVenueAIService({db=pool,fetcher=fetchPublic,infer=runNLI,analyse=p=>runNLI(p,{mode:'parse'}),search=discoverWebSources,now=()=>new Date(),photoResolver=licensedPhoto,imageReader=readCentreImage}={}){
  const busy=new Set();
  async function status(){let modelReady=false;try{modelReady=JSON.parse(await fs.readFile(modelFile,'utf8')).model?.includes('MiniLM');await fs.access(path.join(path.dirname(modelFile),'model.safetensors'));}catch{modelReady=false;}
    try{
      await db.query('SELECT review_revision FROM cooling_centres LIMIT 0');
      const view=(await db.query("SELECT definition FROM pg_views WHERE schemaname=current_schema() AND viewname='centre_ai_eligibility'")).rows[0];
      if(!view?.definition?.includes(MODE))return {ready:false,automatic:false,mode:MODE,counts:{},message:'Run the updated server/sql/centre-sync.sql in Neon to enable the five required checks.'};
      if(!view.definition.includes(CONTACT_POLICY))return {ready:false,automatic:false,mode:MODE,counts:{},message:'Run the updated server/sql/centre-sync.sql in Neon to enable optional contact verification.'};
      const counts=(await db.query("SELECT COUNT(*) FILTER(WHERE status='queued')::int queued,COUNT(*) FILTER(WHERE status='running')::int running,COUNT(*) FILTER(WHERE status='done')::int done,COUNT(*) FILTER(WHERE status IN('blocked','error'))::int blocked FROM centre_source_queue")).rows[0];
      return {ready:modelReady,automatic:process.env.VENUE_AUTO_VERIFY!=='false',mode:MODE,contact_policy:CONTACT_POLICY,model:MODEL,counts,message:modelReady?'Online verification is enabled; contact is required when provided or found.':'Complete the existing venue model setup and install the updated Python requirements.'};
    }catch(cause){if(['42P01','42703'].includes(cause.code))return {ready:false,automatic:false,counts:{},message:'Run the updated server/sql/centre-sync.sql in Neon.'};throw cause;}}
  async function latest(id){return (await db.query('SELECT * FROM centre_ai_runs WHERE centre_id=$1 ORDER BY id DESC LIMIT 1',[id])).rows[0]||null;}
  async function enqueue(){
    await db.query('INSERT INTO centre_source_queue(centre_id) SELECT id FROM cooling_centres ON CONFLICT(centre_id) DO NOTHING');
    await db.query("UPDATE centre_source_queue q SET status='queued',next_at=NOW() FROM centre_ai_eligibility ai WHERE ai.centre_id=q.centre_id AND q.status='done' AND NOT ai.passed");
    await db.query("UPDATE centre_source_queue q SET status='queued',next_at=NOW(),error=NULL FROM cooling_centres c JOIN centre_ai_eligibility ai ON ai.centre_id=c.id JOIN centre_ai_runs r ON r.id=ai.run_id WHERE q.centre_id=c.id AND q.status='blocked' AND centre_contact_value(c.contact)='Not available' AND (r.result->>'contact_policy') IS DISTINCT FROM $1",[CONTACT_POLICY]);
  }
  async function check(id,actor=null){const key=String(id);if(busy.has(key))throw error('Verification is already running.',409);if(busy.size>=2)throw error('Verification is queued while the current checks finish.',409);busy.add(key);let guard,locked=false;
    try{guard=await db.connect();locked=(await guard.query("SELECT pg_try_advisory_lock(hashtext('venue-source-'||$1::text)) acquired",[key])).rows[0].acquired;if(!locked)throw error('Another worker is checking this centre.',409);
      const input=await context(db,id),clock=now();await db.query(`INSERT INTO centre_source_queue(centre_id,status,started_at,attempts) VALUES($1,'running',$2,1) ON CONFLICT(centre_id) DO UPDATE SET status='running',started_at=EXCLUDED.started_at,attempts=centre_source_queue.attempts+1,error=NULL`,[id,clock]);
      const provided=parseSourceLinks(input.row.ai_source_urls),roots=[],discovery_errors=[],sources=[],fetch_reports=[],robots=new Map();const add=value=>{const url=usableWebURL(value);if(url&&!roots.includes(url))roots.push(url);};
      provided.forEach(add);
      for(const s of input.sources.filter(s=>!s.missing_since))for(const url of [s.snapshot.website,s.snapshot.contact_website])if(url)add(url);
      for(const s of input.sources.slice(0,2)){const q=s.snapshot.wikidata;if(!/^Q\d+$/.test(q||''))continue;try{const entity=(await apiJSON('https://www.wikidata.org/wiki/Special:EntityData/'+q+'.json',fetcher)).entities?.[q],geo=entity?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;if(geo&&Math.hypot((geo.latitude-Number(input.row.latitude))*111000,(geo.longitude-Number(input.row.longitude))*111000)<200)for(const claim of entity.claims?.P856||[])add(claim.mainsnak?.datavalue?.value);}catch{}}
      const domains=()=>[...new Set(roots.flatMap(url=>{const host=new URL(url).hostname.replace(/^www\./,'');return [host,'www.'+host];}))],seen=new Set();
      const collect=async url=>{if(seen.has(url)||sources.length>=8||seen.size>=16)return;seen.add(url);try{const doc=await fetchEvidence(url,fetcher,robots,0,domains());if(!sources.some(s=>s.url===doc.url||s.sha256===doc.sha256))sources.push(doc);fetch_reports.push({requested_url:url,url:doc.url,state:'read',provided:provided.includes(url)});}catch(e){discovery_errors.push(url+': '+e.message);fetch_reports.push({requested_url:url,url,state:'unavailable',provided:provided.includes(url),reason:e.message});}};
      // Read supplied pages first; the same source/DNS/redirect checks still apply.
      for(const url of provided)await collect(url);
      for(const url of roots.filter(url=>!provided.includes(url)).slice(0,2))await collect(url);
      if(provided.length)for(const url of [...new Set(provided.map(url=>new URL('/',url).href))].slice(0,2))if(sources.length<6)await collect(url);
      let parsed={sources:[]};
      for(let round=0;round<2&&sources.length&&sources.length<8;round++){
        parsed=await analyse({venue:input.basis,sources});const before=sources.length;
        for(const doc of parsed.sources||[])for(const url of (doc.related_urls||[]).slice(0,3))if(sources.length<8)await collect(url);
        if(sources.length===before)break;
      }
      if(sources.length<8){try{const found=await search(input.row,{fetcher});for(const url of found.urls||[])add(url);discovery_errors.push(...(found.errors||[]));}catch(e){discovery_errors.push(e.message);}
        for(const url of roots)if(sources.length<8)await collect(url);}
      if(sources.length)parsed=await analyse({venue:input.basis,sources});
      const photos=savedPhotos(input.row),previousReport=await latest(id),credits=(previousReport?.result?.photos||[]).filter(p=>photos.includes(p.url));
      try{const imported=await photoResolver(input.sources,input.row,fetcher);for(const photo of imported){if(!credits.some(p=>p.url===photo.url))credits.push(photo);if(!photos.length)photos.push(photo.url);}}catch{}
      const targets=[],references=[];
      for(const url of photos.slice(0,10)){try{targets.push(await imageReader(url,{fetcher}));}catch(e){if(e.code==='UPLOAD_UNAVAILABLE')throw e;targets.push({url,error:e.message});}}
      const refs=[];for(const p of credits)refs.push({url:p.url,source_url:p.source_url});
      // Photo pages need one full name word; text-field checks still require
      // the original name/address branch identity in Python.
      for(const doc of parsed.sources||[])if(doc.photo_name_match===true)for(const url of doc.image_urls||[])if(!refs.some(p=>p.url===url))refs.push({url,source_url:doc.url});
      for(const ref of refs.slice(0,8)){try{references.push({...await imageReader(ref.url,{fetcher}),source_url:ref.source_url});}catch{}}
      let result;
      const suppliedContact=contactValue(input.row.contact);
      const foundContact=(parsed.sources||[]).filter(d=>d.identity_match).map(d=>contactValue(d.profile?.contact)).find(v=>!contactUnavailable(v));
      const verificationVenue={...input.basis,contact:contactUnavailable(suppliedContact)?foundContact||CONTACT_UNAVAILABLE:suppliedContact};
      try{result=await infer({venue:verificationVenue,sources,images:{targets,references}});if(!Array.isArray(result.checks))throw error('AI returned no field checks.');}
      catch(e){result={mode:MODE,status:'error',model:MODEL,model_executed:false,candidate:input.basis,checks:[],sources:[],error_detail:e.message,reason:'AI processing could not complete.',reasons:[e.message]};}
      const checks=REQUIRED.map(key=>result.checks.find(c=>c.key===key)||{key,label:({name:'Name',address:'Address',operating_hours:'Opening hours',contact:'Contact',photos:'Photos'})[key],status:'unconfirmed',reason:'Check did not complete.'});
      const effectiveContact=contactUnavailable(verificationVenue.contact)?contactValue(result.candidate?.contact):verificationVenue.contact;
      const contactRequired=!contactUnavailable(effectiveContact),contactCheck=checks.find(c=>c.key==='contact');
      if(!contactRequired)Object.assign(contactCheck,{value:CONTACT_UNAVAILABLE,status:'not_applicable',required:false,evidence:[],reason:'No contact was provided or found in matching source pages. Contact verification is not required.'});
      else{contactCheck.required=true;if(contactCheck.status==='not_applicable'||contactValue(contactCheck.value)!==effectiveContact)Object.assign(contactCheck,{value:effectiveContact,status:'unconfirmed',reason:'A contact was provided or found; it must match online evidence before publication.'});}
      const accepted=c=>c.status==='matched'||c.key==='contact'&&!contactRequired&&c.status==='not_applicable';
      for(const item of checks.filter(c=>c.key!=='photos'&&c.status==='matched'))if(!item.evidence?.some(e=>sources.some(s=>s.url===e.url)&&e.quote)){item.status='unconfirmed';item.reason='A matching result needs evidence from a webpage that was actually read.';}
      const passed=checks.every(accepted)&&sources.length>0&&checks.filter(c=>c.key!=='photos'&&c.status==='matched').every(c=>c.evidence?.some(e=>sources.some(s=>s.url===e.url)&&e.quote))&&photos.length>0&&checks.find(c=>c.key==='photos').items?.length===photos.length&&checks.find(c=>c.key==='photos').items.every(c=>c.status==='matched'&&c.evidence?.some(e=>references.some(r=>r.url===e.image_url)));
      if(!sources.length)for(const item of checks.filter(c=>c.key!=='photos'&&!accepted(c)&&c.status!=='missing'))item.reason='No source webpage could be read. See Source pages for the retrieval errors.';
      result={...result,mode:MODE,contact_policy:CONTACT_POLICY,contact_required:contactRequired,required_check_count:contactRequired?5:4,model:MODEL,status:passed?'passed':result.status==='error'?'error':'insufficient',checks,photos:credits.filter(p=>photos.includes(p.url)),source_links:provided,fetch_reports,discovered_urls:roots,discovery_errors,publication:passed?'published':'not_published',reasons:passed?[]:checks.filter(c=>!accepted(c)).map(c=>c.label+': '+(c.reason||'not confirmed'))};
      const connection=await db.connect();try{await connection.query('BEGIN');const current=await context(connection,id,true);if(JSON.stringify(input.basis)!==JSON.stringify(current.basis)||JSON.stringify(input.versions)!==JSON.stringify(current.versions))throw error('Details changed during verification. Run AI verification again.',409);
        const final={...current.row};for(const field of ['name','address','operating_hours'])if(missing(final[field])&&result.candidate?.[field])final[field]=tidy(result.candidate[field],field==='address'?1500:180);
        final.contact=effectiveContact;
        final.image_urls=photos;final.image_url=photos[0]||null;
        await connection.query('UPDATE cooling_centres SET name=$1,address=$2,operating_hours=$3,contact=$4,image_urls=$5::text[],image_url=$6,review_revision=review_revision+CASE WHEN $8::boolean THEN 1 ELSE 0 END,updated_at=NOW() WHERE id=$7',[final.name,final.address,final.operating_hours,final.contact,photos,photos[0]||null,id,JSON.stringify(profileBasis(final))!==JSON.stringify(input.basis)]);
        const expires=new Date(+clock+14*86400000);result.details=profileBasis(final);delete result.candidate;
        const row=(await connection.query(`INSERT INTO centre_ai_runs(centre_id,status,model,basis,osm_versions,result,checked_at,expires_at,checked_by) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7,$8,$9) RETURNING *`,[id,result.status,MODEL,JSON.stringify(profileBasis(final)),JSON.stringify(input.versions),JSON.stringify(result),clock,expires,actor?.id||null])).rows[0];
        await connection.query(`UPDATE cooling_centres SET verified=$2::boolean,verification_status=CASE WHEN $2::boolean THEN 'verified' ELSE 'pending' END,source_auto_published=$2::boolean,ai_approved_run_id=CASE WHEN $2::boolean THEN $3::bigint ELSE NULL END,verified_by=NULL,verified_at=CASE WHEN $2::boolean THEN $4::timestamptz ELSE NULL END,next_inspection_date=CASE WHEN $2::boolean THEN ($5::timestamptz AT TIME ZONE 'Asia/Kuala_Lumpur')::date ELSE NULL END,updated_at=NOW() WHERE id=$1`,[id,passed,row.id,clock,expires]);
        await connection.query('UPDATE centre_source_queue SET status=$2,next_at=$3,finished_at=$4,error=$5 WHERE centre_id=$1',[id,passed?'done':result.status==='error'?'error':'blocked',new Date(+clock+(result.status==='error'?3600000:7*86400000)),clock,result.reasons.join(' ').slice(0,1500)||null]);
        await connection.query(`INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary,details) VALUES($1,'AI verification','Checked centre fields','Cooling Centres','cooling_centre',$2,$3,$4::jsonb)`,[actor?.id||null,String(id),final.name+': '+(passed?'all required checks passed':'not published'),JSON.stringify({run_id:row.id,status:result.status})]);await connection.query('COMMIT');return row;
      }catch(e){await connection.query('ROLLBACK').catch(()=>{});throw e;}finally{connection.release();}
    }catch(e){if(locked)await db.query("UPDATE centre_source_queue SET status='error',error=$2,next_at=NOW()+INTERVAL '1 minute',finished_at=NOW() WHERE centre_id=$1 AND status='running'",[id,e.message.slice(0,1500)]).catch(()=>{});throw e;}
    finally{if(locked)await guard.query("SELECT pg_advisory_unlock(hashtext('venue-source-'||$1::text))",[key]).catch(()=>{});guard?.release();busy.delete(key);}
  }
  async function saveProfile(id,body,files,actor){
    const connection=await db.connect();try{await connection.query('BEGIN');const input=await context(connection,id,true),c=input.row;
      if(!Number.isSafeInteger(Number(body.reviewRevision))||Number(body.reviewRevision)!==Number(c.review_revision))throw error('These details changed while you were editing. Close and reopen Edit to load the latest version.',409);
      const required=(key,max)=>{if(typeof body[key]!=='string'||body[key].trim().length>max)throw error('Enter valid '+key+'.');return body[key].trim();};
      const name=required('name',180),address=required('address',1500),hours=required('operatingHours',180),contact=contactValue(required('contact',100));
      if(!name||!address)throw error('Name and address are required to save a centre.');
      const latitude=Number(body.latitude),longitude=Number(body.longitude);if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<3||latitude>3.30||longitude<101.55||longitude>101.80)throw error('The map coordinates must be in Kuala Lumpur.');
      if(latitude!==Number(c.latitude)||longitude!==Number(c.longitude))throw error('Map coordinates are managed by the imported centre record.');
      const access=parseCentreAccess(body,c),sourceLinks=parseSourceLinks(body.sourceUrls,c.ai_source_urls||[]);
      const last=await latest(id),previous=[...new Set([...savedPhotos(c),...(last?.result?.photos||[]).map(p=>p.url)])].slice(0,10);
      const photos=resolvePhotoOrder(body.photoOrder,files.map(f=>'/uploads/'+f.filename),previous);
      const changed=JSON.stringify(profileBasis(c))!==JSON.stringify(profileBasis({...c,name,address,latitude,longitude,operating_hours:hours,contact,image_urls:photos,image_url:photos[0]||null,ai_source_urls:sourceLinks}));
      const row=(await connection.query(`UPDATE cooling_centres SET name=$1,address=$2,latitude=$3,longitude=$4,operating_hours=$5,contact=$6,access_policy=$7,access_notes=$8,image_urls=$9::text[],image_url=$10,ai_source_urls=$11::text[],
        verified=CASE WHEN $13::boolean THEN FALSE ELSE verified END,verification_status=CASE WHEN $13::boolean THEN 'pending' ELSE verification_status END,source_auto_published=CASE WHEN $13::boolean THEN FALSE ELSE source_auto_published END,ai_approved_run_id=CASE WHEN $13::boolean THEN NULL ELSE ai_approved_run_id END,review_revision=review_revision+1,updated_at=NOW() WHERE id=$12 RETURNING *`,[name,address,latitude,longitude,hours,contact,access.policy,access.notes,photos,photos[0]||null,sourceLinks,id,changed])).rows[0];
      if(changed)await connection.query(`INSERT INTO centre_source_queue(centre_id,status,next_at) VALUES($1,'queued',NOW()) ON CONFLICT(centre_id) DO UPDATE SET status='queued',next_at=NOW(),error=NULL`,[id]);
      await connection.query(`INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary) VALUES($1,$2,'Edited centre for AI recheck','Cooling Centres','cooling_centre',$3,$4)`,[actor.id,actor.fullName||'Administrator',String(id),'Saved '+name+(changed?'; publication removed until all required AI checks pass':'; purchase category updated without changing verified details')]);
      await connection.query('COMMIT');return row;
    }catch(e){await connection.query('ROLLBACK').catch(()=>{});throw e;}finally{connection.release();}
  }

  async function processBatch({limit=10}={}){
    const guard=await db.connect();let acquired=false;
    try{
      acquired=(await guard.query("SELECT pg_try_advisory_lock(hashtext('venue-source-batch')) acquired")).rows[0].acquired;
      if(!acquired)return {processed:0,busy:true};
      await enqueue();
      const rows=(await db.query(`SELECT q.centre_id FROM centre_source_queue q JOIN cooling_centres c ON c.id=q.centre_id
        WHERE(q.status<>'running' AND q.next_at<=NOW()) OR(q.status='running' AND q.started_at<NOW()-INTERVAL '15 minutes')
        ORDER BY EXISTS(SELECT 1 FROM centre_sync_sources s WHERE s.centre_id=c.id AND(s.snapshot->>'website' IS NOT NULL OR s.snapshot->>'wikidata' IS NOT NULL)) DESC,
          c.verified DESC,q.next_at,q.centre_id LIMIT $1::int`,[Math.max(1,Math.min(100,Number(limit)||10))])).rows;
      let processed=0,failed=0;
      for(const row of rows){try{const result=await check(row.centre_id);processed++;if(result.status==='error')failed++;}catch(cause){failed++;console.error('Venue source '+row.centre_id+': '+cause.message);}}
      const more=(await db.query("SELECT COUNT(*)::int n FROM centre_source_queue WHERE status<>'running' AND next_at<=NOW()")).rows[0].n;
      return {processed,failed,remaining_due:more};
    }finally{if(acquired)await guard.query("SELECT pg_advisory_unlock(hashtext('venue-source-batch'))").catch(()=>{});guard.release();}
  }
  return {status,latest,check,enqueue,processBatch,saveProfile};
}

export function registerVenueAIRoutes(app,{auth,admin,ar,service=createVenueAIService(),root=uploadRoot}){
  const id=q=>{if(!/^\d+$/.test(q.params.id))throw error('Centre not found.',404);return q.params.id;};
  const verifyLimit=rateLimit({windowMs:60000,limit:6,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'Please wait before starting another verification.'}});
  const upload=multer({storage:multer.diskStorage({destination:(_q,_f,cb)=>cb(null,root),filename:(_q,f,cb)=>cb(null,'centre-'+crypto.randomUUID()+({'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[f.mimetype]||'.bin'))}),limits:{files:10,fileSize:5*1024*1024,fields:25},fileFilter:(_q,f,cb)=>['image/jpeg','image/png','image/webp'].includes(f.mimetype)?cb(null,true):cb(error('Only JPG, PNG and WebP photos are supported.'))}).array('images',10);
  app.get('/api/admin/venue-ai/status',auth,admin,ar(async(_q,s)=>s.json(await service.status())));
  app.get('/api/admin/centres/:id/ai',auth,admin,ar(async(q,s)=>s.json(await service.latest(id(q)))));
  app.post('/api/admin/centres/:id/ai/check',auth,admin,verifyLimit,ar(async(q,s)=>{
    const centreId=id(q);await context(pool,centreId);
    await pool.query(`INSERT INTO centre_source_queue(centre_id,status,next_at) VALUES($1,'queued',NOW()) ON CONFLICT(centre_id) DO UPDATE SET next_at=NOW(),status=CASE WHEN centre_source_queue.status='running' THEN 'running' ELSE 'queued' END,error=NULL`,[centreId]);
    setTimeout(()=>service.check(centreId,q.session.user).catch(e=>{if(e.status!==409)console.error('Manual AI recheck: '+e.message);}),0).unref?.();
    s.status(202).json({queued:true,message:'AI verification started. Results will update automatically.'});
  }));
  app.post('/api/admin/centres/:id/ai/profile',auth,admin,upload,ar(async(q,s)=>{
    let saved=false;const files=q.files||[];try{for(const f of files)await validateImage(f);const row=await service.saveProfile(id(q),q.body,files,q.session.user);saved=true;s.json({centre:row,message:'Saved. This centre stays unpublished until the new AI checks pass.'});}
    finally{if(!saved)await Promise.all(files.map(f=>fs.unlink(f.path).catch(()=>{})));}
  }));
}

export async function runVenueAutomationCycle({db=pool,service=createVenueAIService({db}),discover}={}){
  if(discover){
    const latest=(await db.query('SELECT started_at FROM centre_sync_jobs ORDER BY id DESC LIMIT 1')).rows[0];
    const success=(await db.query("SELECT started_at FROM centre_sync_jobs WHERE status='success' ORDER BY id DESC LIMIT 1")).rows[0];
    // Weekly discovery; a failed Overpass request waits at least an hour before retry.
    if((!success||Date.now()-Date.parse(success.started_at)>7*86400000)&&(!latest||Date.now()-Date.parse(latest.started_at)>3600000)){
      try{await discover();}catch(cause){console.error('Automatic OSM discovery: '+cause.message);}
    }
  }
  return service.processBatch({limit:Number(process.env.VENUE_AI_BATCH_LIMIT)||10});
}

export function startVenueAutomation({db=pool,service=createVenueAIService({db}),discover,delayMs=2000}={}){
  let stopped=false,timer,active=false;
  const tick=async()=>{
    if(stopped||active)return;active=true;let next=60000;
    try{
      const state=await service.status();
      if(state.ready&&state.automatic){
        const result=await runVenueAutomationCycle({db,service,discover});
        if(result.remaining_due>0)next=2000;
      }
    }catch(cause){console.error('Automatic venue source checks: '+cause.message);}
    finally{active=false;if(!stopped){timer=setTimeout(tick,next);timer.unref?.();}}
  };
  if(process.env.VENUE_AUTO_VERIFY!=='false'){timer=setTimeout(tick,delayMs);timer.unref?.();}
  return {stop(){stopped=true;clearTimeout(timer);}};
}

async function main(){try{
  const service=createVenueAIService();
  if(process.argv[2]==='status')console.log(JSON.stringify(await service.status(),null,2));
  else if(process.argv[2]==='auto'){
    if(!(await service.status()).ready)throw error('Run the SQL upgrade and complete the existing venue-model setup first.');
    const {createCentreSyncService}=await import('./centreSync.js');
    const discovery=createCentreSyncService();
    const result=await runVenueAutomationCycle({service,discover:()=>discovery.run()});
    console.log(JSON.stringify(result,null,2));if(result.failed)process.exitCode=1;
  }else if(process.argv[2]==='check'){
    const id=process.argv[3];
    if(/^\d+$/.test(id||''))console.log(JSON.stringify(await service.check(id),null,2));
    else console.log(JSON.stringify(await service.processBatch({limit:Number(process.env.VENUE_AI_BATCH_LIMIT)||50}),null,2));
  }else throw error('Usage: node src/centreAI.js status|auto|check [centre-id]');
}finally{await pool.end();}}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(cause=>{console.error(cause.message);process.exitCode=1;});
