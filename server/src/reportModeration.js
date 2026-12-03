import {pool} from './db.js';

export const REPORT_STATES=['published','under_review','temporarily_hidden','removed','rejected'];
const allowedAI=r=>['relevant','partially_relevant'].includes(r.ai_relevance)||r.admin_review_override===true;
const fail=(message,status=409)=>Object.assign(new Error(message),{status});

export function createReportModeration({db=pool}={}){
  async function review(id,action,note,actor){
    if(!/^[1-9]\d{0,18}$/.test(String(id))||BigInt(id)>9223372036854775807n)throw fail('Invalid report ID.',400);
    if(!['approve','reject','republish','remove'].includes(action))throw fail('Choose a valid report action.',400);
    if(typeof note!=='string'||note.length>2000)throw fail('Use at most 2,000 characters for the review note.',400);
    if(action==='reject'&&!note.trim())throw fail('Enter a reason for rejecting this review request.',400);
    const c=await db.connect();
    try{
      await c.query('BEGIN');
      const r=(await c.query('SELECT * FROM user_reports WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!r)throw fail('Report not found.',404);
      const author=(await c.query('SELECT id,account_status FROM users WHERE id=$1::bigint FOR UPDATE',[r.user_id])).rows[0];
      const expected=['approve','reject'].includes(action)?'under_review':'temporarily_hidden';
      if(r.publication_status!==expected)throw fail('This report changed or this action is unavailable for its current status. Refresh the report.');
      if(action==='republish'&&!allowedAI(r))throw fail('Only AI-relevant reports or reports already approved through an administrator review can be republished.');
      const state={approve:'published',reject:'rejected',republish:'published',remove:'removed'}[action];
      const override=action==='approve'&&!['relevant','partially_relevant'].includes(r.ai_relevance);
      const result=(await c.query(`UPDATE user_reports SET publication_status=$2::text,
        status=CASE WHEN $2::text='published' THEN 'approved' ELSE 'rejected' END,
        admin_review_override=COALESCE(admin_review_override,FALSE) OR $3::boolean,
        review_note=$4::text,reviewed_by=$5::bigint,reviewed_at=NOW(),
        published_at=CASE WHEN $2::text='published' THEN NOW() ELSE published_at END,updated_at=NOW()
        WHERE id=$1::bigint RETURNING *`,[id,state,override,note.trim()||null,actor.id])).rows[0];
      await c.query('UPDATE report_flags SET active=FALSE,resolved_at=NOW() WHERE report_id=$1 AND active=TRUE',[id]);
      await c.query(`INSERT INTO admin_activity_logs(admin_id,admin_name,action,module,record_type,record_id,summary,details)
        VALUES($1,$2,$3,'Report Review','user_report',$4,$5,$6::jsonb)`,
        [actor.id,actor.fullName||'Administrator',action,String(id),`${action}: ${r.title}`,
          JSON.stringify({from:r.publication_status,to:state,ai_relevance:r.ai_relevance,ai_override:override,note:note.trim()||null})]);
      const account=(await c.query("SELECT account_status,(SELECT COUNT(*)::int FROM user_reports WHERE user_id=$1::bigint AND publication_status IN('rejected','removed')) AS rejected_removed_reports FROM users WHERE id=$1::bigint",[r.user_id])).rows[0];
      await c.query('COMMIT');return {...result,account_deactivated:author?.account_status==='active'&&account?.account_status==='deactivated',rejected_removed_reports:account?.rejected_removed_reports||0};
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  }
  return {review};
}

export function registerReportModeration(app,{auth,admin,ar,upload,str,file,db=pool,service=createReportModeration({db})}){
  app.get('/api/admin/reports',auth,admin,ar(async(q,s)=>{
    const state=REPORT_STATES.includes(q.query.status)?q.query.status:null;
    const result=await db.query(`SELECT r.*,u.full_name reporter_name,u.email reporter_email,
      u.username reporter_username,u.avatar_url reporter_avatar,u.community_username,u.community_avatar,
      (SELECT COUNT(*)::int FROM report_flags f WHERE f.report_id=r.id AND f.active) flag_count,
      COALESCE((SELECT json_agg(json_build_object('reason',f.reason,'details',f.details,'created_at',f.created_at) ORDER BY f.created_at)
        FROM report_flags f WHERE f.report_id=r.id AND f.active),'[]'::json) flags,
      COALESCE((SELECT array_agg(i.image_url::text ORDER BY i.id) FROM report_images i WHERE i.report_id=r.id),
        CASE WHEN r.image_url IS NULL THEN ARRAY[]::text[] ELSE ARRAY[r.image_url::text] END) images
      FROM user_reports r JOIN users u ON u.id=r.user_id
      ${state?'WHERE r.publication_status=$1':''} ORDER BY r.created_at DESC,r.id DESC`,state?[state]:[]);
    s.set('Cache-Control','no-store').json(result.rows);
  }));
  app.post('/api/admin/reports/:id/review',auth,admin,upload.none(),ar(async(q,s)=>{
    try{
      const action=q.body.action||({approved:'approve',rejected:'reject'}[q.body.status]);
      s.json(await service.review(q.params.id,action,str(q.body.note),q.session.user));
    }catch(e){
      if(['42703','42P01'].includes(e.code))throw fail('The report database upgrade is missing. Run the supplied moderation SQL upgrades in Neon, then try again.',503);
      throw e;
    }
  }));
}
