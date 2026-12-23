import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { services, validTime, validDate, minutes, slots, studioNow } from '../catalog.mjs';
import { query, transaction, initialize, hours } from '../database.mjs';
import { normalizePhone, normalizeName, validClientIdentity } from '../client-auth.mjs';

const digest=s=>createHash('sha256').update(s).digest('hex');
const equal=(a,b)=>timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));
function reply(res,status,data,headers={}) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});
  res.end(JSON.stringify(data));
}
async function body(req) {
  if(req.body && typeof req.body==='object') return req.body;
  if(typeof req.body==='string') return JSON.parse(req.body);
  let text='';
  for await(const chunk of req) {
    text+=chunk;
    if(text.length>12000) throw new SyntaxError('Dados muito longos.');
  }
  return JSON.parse(text||'{}');
}
function token(req) {
  return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('studio_session='))?.slice(15);
}
async function loggedIn(req) {
  const t=token(req);
  if(!t || !/^[a-f0-9]{64}$/.test(t)) return false;
  return (await query('SELECT 1 FROM studio_sessions WHERE token=$1 AND expires>now()',[digest(t)])).rowCount>0;
}
const cookie=(value,age)=>'studio_session='+value+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+age;
const clientCookie=(value,age)=>'client_session='+value+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+age;
async function clientSession(req) {
  const t=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('client_session='))?.slice(15);
  if(!t || !/^[a-f0-9]{64}$/.test(t)) return null;
  const r=await query('SELECT phone,name FROM studio_client_sessions WHERE token=$1 AND expires>now()',[digest(t)]);
  return r.rows[0] || null;
}
async function busyFor(client,date) {
  return (await client.query("SELECT time,duration FROM studio_appointments WHERE date=$1 AND status<>'cancelado'",[date])).rows;
}
export default async function handler(req,res) {
  try {
    const url=new URL(req.url,'https://localhost');
    const route=url.searchParams.get('route') || url.pathname.split('/').pop();
    if(req.method==='POST' && req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)
      return reply(res,403,{error:'Origem inválida.'});
    if(req.method==='GET' && route==='services') return reply(res,200,{services});
    if(!process.env.DATABASE_URL)
      return reply(res,503,{error:'A agenda ainda está sendo configurada.'});
    await initialize();
    if(req.method==='GET' && route==='dates') {
      const rows=(await query("SELECT DISTINCT date FROM studio_appointments WHERE status IN ('confirmado','concluido') AND date<=$1 ORDER BY date",['2028-12-31'])).rows;
      return reply(res,200,{dates:rows.map(r=>r.date),blocked:(await hours()).blocked});
    }
    if(route==='feedback' && req.method==='GET') {
      const id=url.searchParams.get('id') || '';
      if(!/^[a-f0-9]{24}$/.test(id)) return reply(res,404,{error:'Link de avaliação inválido.'});
      const r=await query("SELECT a.status, f.appointment_id FROM studio_appointments a LEFT JOIN studio_feedback f ON f.appointment_id=a.id WHERE a.id=$1",[id]);
      if(!r.rowCount || r.rows[0].status!=='concluido') return reply(res,404,{error:'Avaliação disponível após a conclusão do atendimento.'});
      return reply(res,200,{submitted:!!r.rows[0].appointment_id});
    }
    if(route==='feedback' && req.method==='POST') {
      const b=await body(req);
      if(typeof b.id!=='string' || !/^[a-f0-9]{24}$/.test(b.id) || !Number.isInteger(b.rating) || b.rating<0 || b.rating>5 || typeof b.recommends!=='boolean')
        return reply(res,400,{error:'Escolha uma nota de 0 a 5 e responda à pergunta.'});
      const r=await query("INSERT INTO studio_feedback(appointment_id,rating,recommends) SELECT id,$2,$3 FROM studio_appointments WHERE id=$1 AND status='concluido' ON CONFLICT DO NOTHING RETURNING appointment_id",[b.id,b.rating,b.recommends]);
      return r.rowCount ? reply(res,201,{ok:true}) : reply(res,409,{error:'Avaliação já enviada ou atendimento indisponível.'});
    }
    if(req.method==='GET' && route==='availability') {
      const date=url.searchParams.get('date'), s=services.find(x=>x.id===url.searchParams.get('service'));
      if(!validDate(date) || !s) return reply(res,200,{times:[]});
      return reply(res,200,{times:slots(date,s,await hours(),await busyFor({query},date))});
    }
    if(req.method==='POST' && route==='book') {
      const b=await body(req), s=services.find(x=>x.id===b.service);
      const name=typeof b.name==='string'?b.name.trim():'', phone=typeof b.phone==='string'?b.phone.trim():'';
      const notes=typeof b.notes==='string'?b.notes.trim().slice(0,500):'';
      if(!s || !validDate(b.date) || !validTime(b.time) || name.length<2 || name.length>100 || phone.replace(/\D/g,'').length<10 || phone.length>25)
        return reply(res,400,{error:'Informe o serviço, data, nome e telefone com DDD.'});
      const result=await transaction(async c=>{
        const available=slots(b.date,s,await hours(c),await busyFor(c,b.date));
        if(!available.includes(b.time)) return null;
        const id=randomBytes(12).toString('hex');
        await c.query('INSERT INTO studio_appointments(id,service,date,time,duration,price,name,phone,notes,created) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [id,s.id,b.date,b.time,s.duration,s.price,name,phone,notes,new Date().toISOString()]);
        return {id,service:s.name,date:b.date,time:b.time};
      });
      return result ? reply(res,201,result) : reply(res,409,{error:'Este horário não está mais disponível. Escolha outro.'});
    }
    if(req.method==='POST' && route==='client-login') {
      const b=await body(req);
      if(!validClientIdentity(b.name,b.phone))
        return reply(res,400,{error:'Informe seu nome e telefone com DDD.'});
      const phone=normalizePhone(b.phone), name=normalizeName(b.name);
      const ip=digest(String(req.headers['x-forwarded-for']||'local').split(',')[0].trim());
      const attempt=await query(`INSERT INTO studio_attempts(id,count,expires) VALUES ($1,1,now()+interval '15 minutes')
        ON CONFLICT(id) DO UPDATE SET count=CASE WHEN studio_attempts.expires<now() THEN 1 ELSE studio_attempts.count+1 END,
        expires=CASE WHEN studio_attempts.expires<now() THEN now()+interval '15 minutes' ELSE studio_attempts.expires END RETURNING count`,['client:'+ip]);
      if(attempt.rows[0].count>10) return reply(res,429,{error:'Tente novamente em alguns minutos.'});
      const found=await query(`SELECT 1 FROM studio_appointments
        WHERE regexp_replace(phone,'[^0-9]','','g')=$1
        AND lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=$2 LIMIT 1`,[phone,name]);
      if(!found.rowCount) return reply(res,401,{error:'Nome ou telefone não encontrado.'});
      const t=randomBytes(32).toString('hex');
      await query('INSERT INTO studio_client_sessions(token,phone,name,expires) VALUES ($1,$2,$3,now()+interval \'8 hours\')',[digest(t),phone,name]);
      await query('DELETE FROM studio_attempts WHERE id=$1',['client:'+ip]);
      return reply(res,200,{ok:true},{'Set-Cookie':clientCookie(t,28800)});
    }
    if(req.method==='GET' && route==='client-bookings') {
      const session=await clientSession(req);
      if(!session) return reply(res,401,{error:'Entre para consultar seus agendamentos.'});
      const appointments=(await query(`SELECT id,service,date,time,status,created FROM studio_appointments
        WHERE regexp_replace(phone,'[^0-9]','','g')=$1
        AND lower(regexp_replace(trim(name),'[[:space:]]+',' ','g'))=$2
        ORDER BY created DESC`,[session.phone,session.name])).rows;
      return reply(res,200,{appointments});
    }
    if(req.method==='POST' && route==='client-logout') {
      const t=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('client_session='))?.slice(15);
      if(t && /^[a-f0-9]{64}$/.test(t)) await query('DELETE FROM studio_client_sessions WHERE token=$1',[digest(t)]);
      return reply(res,200,{ok:true},{'Set-Cookie':clientCookie('',0)});
    }
    if(req.method==='POST' && route==='login') {
      if(!process.env.STUDIO_OWNER_PASSWORD || process.env.STUDIO_OWNER_PASSWORD.length<12)
        return reply(res,503,{error:'O acesso de gerenciamento ainda está sendo configurado.'});
      const b=await body(req);
      const ip=digest(String(req.headers['x-forwarded-for']||'local').split(',')[0].trim());
      const attempt=await query(`INSERT INTO studio_attempts(id,count,expires) VALUES ($1,1,now()+interval '15 minutes')
        ON CONFLICT(id) DO UPDATE SET count=CASE WHEN studio_attempts.expires<now() THEN 1 ELSE studio_attempts.count+1 END,
        expires=CASE WHEN studio_attempts.expires<now() THEN now()+interval '15 minutes' ELSE studio_attempts.expires END RETURNING count`,[ip]);
      if(attempt.rows[0].count>10) return reply(res,429,{error:'Tente novamente em alguns minutos.'});
      if(typeof b.password!=='string' || !equal(b.password,process.env.STUDIO_OWNER_PASSWORD))
        return reply(res,401,{error:'Senha incorreta.'});
      const t=randomBytes(32).toString('hex');
      await query("INSERT INTO studio_sessions(token,expires) VALUES ($1,now()+interval '8 hours')",[digest(t)]);
      await query('DELETE FROM studio_attempts WHERE id=$1',[ip]);
      return reply(res,200,{ok:true},{'Set-Cookie':cookie(t,28800)});
    }
    if(!await loggedIn(req)) return reply(res,401,{error:'Entre na área da dona.'});
    if(req.method==='POST' && route==='logout') {
      await query('DELETE FROM studio_sessions WHERE token=$1',[digest(token(req))]);
      return reply(res,200,{ok:true},{'Set-Cookie':cookie('',0)});
    }
    if(req.method==='GET' && route==='owner') {
      const appointments=(await query('SELECT a.*, f.rating, f.recommends FROM studio_appointments a LEFT JOIN studio_feedback f ON f.appointment_id=a.id WHERE a.archived=false ORDER BY a.date,a.time')).rows;
      return reply(res,200,{appointments,hours:await hours(),today:studioNow().date});
    }
    if(req.method==='POST' && route==='status') {
      const b=await body(req);
      if(b.status==='arquivar') {
        const archived=await query("UPDATE studio_appointments SET archived=true WHERE id=$1 AND status='cancelado'",[String(b.id)]);
        return archived.rowCount ? reply(res,200,{ok:true}) : reply(res,400,{error:'Agendamento cancelado indisponível.'});
      }
      if(!['concluido','cancelado'].includes(b.status)) return reply(res,400,{error:'Status inválido.'});
      const r=await query("UPDATE studio_appointments SET status=$1 WHERE id=$2 AND status='confirmado'",[b.status,String(b.id)]);
      return r.rowCount ? reply(res,200,{ok:true}) : reply(res,400,{error:'Agendamento indisponível.'});
    }
    if(req.method==='POST' && route==='hours') {
      const b=await body(req);
      if(!Array.isArray(b.days) || !b.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6) ||
        !validTime(b.open) || minutes(b.open)>840 || !validTime(b.close) || minutes(b.close)-minutes(b.open)<30 ||
        !Array.isArray(b.blocked) || b.blocked.length>365 || !b.blocked.every(validDate))
        return reply(res,400,{error:'Confira os dias, horários e datas.'});
      const byDate=b.byDate || {};
      if(typeof byDate!=='object' || Array.isArray(byDate) || Object.keys(byDate).length>1100 ||
        !Object.entries(byDate).every(([date,times])=>validDate(date) && Array.isArray(times) &&
          times.length<=48 && times.every(validTime) && new Set(times).size===times.length))
        return reply(res,400,{error:'Confira os horários de cada data.'});
      await transaction(c=>c.query('UPDATE studio_settings SET value=$1 WHERE key=$2',
        [JSON.stringify({days:[...new Set(b.days)],open:b.open,close:b.close,blocked:[...new Set(b.blocked)],byDate}),'hours']));
      return reply(res,200,{ok:true});
    }
    return reply(res,404,{error:'Página não encontrada.'});
  } catch(err) {
    if(err instanceof SyntaxError) return reply(res,400,{error:'Dados inválidos.'});
    console.error('Falha ao processar a solicitação da agenda.',err);
    return reply(res,500,{error:'Não foi possível concluir a operação.'});
  }
}
