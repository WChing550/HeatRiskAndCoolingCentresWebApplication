export const DEFAULT_REMINDERS=Object.freeze([
  'Bring an umbrella for shade.',
  'Apply sunscreen before going outdoors.',
  'Carry drinking water and stay hydrated.',
  'Go to the nearest cooling centre.',
  'Wear lightweight, breathable clothing.',
  'Bring a small portable fan when going outdoors.',
]);
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
export function validateReminders(value){
  if(!Array.isArray(value)||value.length<1||value.length>20||value.some(t=>typeof t!=='string'))throw fail('Enter between 1 and 20 reminders.');
  const items=value.map(t=>t.trim().replace(/\s+/g,' '));
  if(items.some(t=>t.length<3||t.length>240))throw fail('Each reminder must contain 3–240 characters.');
  return items;
}
export async function readReminderSettings(db,{lock=false}={}){
  const row=(await db.query(`SELECT reminders,revision,updated_at,updated_by FROM heat_alert_settings WHERE id=1${lock?' FOR SHARE':''}`)).rows[0];
  if(!row)throw fail('Run the updated server/sql/admin-dashboard-update.sql in the application database.',503);
  return row;
}
export async function saveReminderSettings(db,body,actor){
  const reminders=validateReminders(body?.reminders),revision=body?.revision;
  if(!Number.isSafeInteger(revision)||revision<1)throw fail('Reload the shared reminders before saving.');
  const c=await db.connect();
  try{
    await c.query('BEGIN');
    const current=(await c.query('SELECT * FROM heat_alert_settings WHERE id=1 FOR UPDATE')).rows[0];
    if(!current)throw fail('Run the updated admin dashboard SQL upgrade.',503);
    if(current.revision!==revision)throw fail('Another administrator changed these reminders. Cancel, reload and review the latest version before saving.',409);
    const result=(await c.query('UPDATE heat_alert_settings SET reminders=$1::jsonb,revision=revision+1,updated_by=$2,updated_at=NOW() WHERE id=1 RETURNING reminders,revision,updated_at,updated_by',[JSON.stringify(reminders),actor.id])).rows[0];
    // Existing live/upcoming forecasts share the new wording. Archived alerts
    // retain the snapshot saved with them; all future jobs use the new revision.
    await c.query("UPDATE heat_alerts SET reminders=$1::jsonb,reminder_revision=$2,updated_at=NOW() WHERE origin='forecast' AND status IN('published','draft') AND ends_at>NOW()",[JSON.stringify(reminders),result.revision]);
    await c.query("INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary,details) VALUES($1,$2,'Updated shared reminders','Alert Management','heat_alert_settings','1','Updated reminders for current and future forecast alerts',$3::jsonb)",[actor.id,actor.fullName||'Administrator',JSON.stringify({from:current.reminders,to:reminders,revision:result.revision})]);
    await c.query('COMMIT');return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
export function registerReminderRoutes(app,{auth,admin,ar,db}){
  app.get('/api/admin/alert-reminders',auth,admin,ar(async(_q,s)=>s.set('Cache-Control','no-store').json(await readReminderSettings(db))));
  app.put('/api/admin/alert-reminders',auth,admin,ar(async(q,s)=>s.json(await saveReminderSettings(db,q.body,q.session.user))));
  const readOnly=(_q,s)=>s.status(409).json({error:'Heat alerts are generated automatically from weather forecasts. You can edit the shared reminders, but cannot create, edit, copy, publish or deactivate individual alerts.'});
  app.post('/api/admin/alerts',auth,admin,readOnly);
  app.put('/api/admin/alerts/:id',auth,admin,readOnly);
  app.patch('/api/admin/alerts/:id/status',auth,admin,readOnly);
}
