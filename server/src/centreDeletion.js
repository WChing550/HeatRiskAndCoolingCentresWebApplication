import {pool} from './db.js';
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
export function parseCentreIds(value){
  if(!Array.isArray(value)||value.length<1||value.length>5000)throw fail('Select between 1 and 5000 cooling centres.');
  const ids=value.map(id=>{
    if(typeof id!=='string'&&typeof id!=='number'||typeof id==='number'&&!Number.isSafeInteger(id))throw fail('Invalid cooling centre selection.');
    const text=String(id);
    if(!/^[1-9]\d{0,18}$/.test(text)||BigInt(text)>9223372036854775807n)throw fail('Invalid cooling centre selection.');
    return text;
  });
  return [...new Set(ids)];
}
export function createCentreDeletion({db=pool}={}){
  async function remove(value,actor){
    const ids=parseCentreIds(value),c=await db.connect();
    try{
      await c.query('BEGIN');
      const lock=(await c.query("SELECT pg_try_advisory_xact_lock(hashtext('heatsafe-osm-centres')) AS acquired")).rows[0];
      if(!lock.acquired)throw fail('OSM synchronisation is running. Try deleting these centres again when it finishes.',409);
      const centres=(await c.query('SELECT id,name FROM cooling_centres WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[ids])).rows;
      if(centres.length!==ids.length)throw fail('Some selected centres no longer exist. Refresh the list and select them again.',409);
      // Retain source tombstones: the next OSM sync must not recreate deletions.
      if((await c.query("SELECT to_regclass('centre_sync_sources') IS NOT NULL AS present")).rows[0].present)
        await c.query('UPDATE centre_sync_sources SET centre_id=NULL WHERE centre_id=ANY($1::bigint[])',[ids]);
      const deleted=(await c.query('DELETE FROM cooling_centres WHERE id=ANY($1::bigint[]) RETURNING id,name',[ids])).rows;
      await c.query(`INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary,details)
        VALUES($1::bigint,$2::text,$3::text,'Cooling Centres','cooling_centre',$4::text,$5::text,$6::jsonb)`,
        [actor.id,actor.fullName||'Administrator',ids.length===1?'Deleted cooling centre':'Deleted cooling centres',ids.length===1?ids[0]:null,
          `Deleted ${deleted.length} cooling centre${deleted.length===1?'':'s'}`,JSON.stringify({centres:deleted})]);
      await c.query('COMMIT');return {deleted_count:deleted.length,deleted_ids:deleted.map(c=>String(c.id)),message:'Cooling centres deleted.'};
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  }
  return {remove};
}
export function registerCentreDeletionRoutes(app,{auth,admin,ar,db=pool,service=createCentreDeletion({db})}){
  app.post('/api/admin/centres/bulk-delete',auth,admin,ar(async(q,s)=>s.json(await service.remove(q.body?.ids,q.session.user))));
  app.delete('/api/admin/centres/:id',auth,admin,ar(async(q,s)=>s.json(await service.remove([q.params.id],q.session.user))));
}
