// v370 11B.7.2a: optional customer/device projection; independent profile revision.
const HOST = 'https://v370.pages.dev';
const MAX = 2048;
const RATE_LIMIT = 15;
const WINDOW_MS = 60_000;
const CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}(?:-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){4}$/;
const SHORT = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const STATES = new Set(['Pendiente','Diagnóstico','Presupuestado','Reparación','Listo para retirar','Entregado','Cancelado']);
const LABEL = {Pendiente:'Recibido','Diagnóstico':'En diagnóstico','Reparación':'En reparación'};
class Invalid extends Error { constructor(status, message) { super(message); this.status = status; } }
function json(status, body, extra={}) {
  return new Response(JSON.stringify(body), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff',...extra}});
}
const fail = (status,error) => json(status,{ok:false,error});
const encode = new TextEncoder();
async function digest(value) { return new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(value))); }
async function hash(value) { return Array.from(await digest(value), b=>b.toString(16).padStart(2,'0')).join(''); }
async function authorized(request, secret) {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization')||'');
  if (!token) return false;
  const [a,b] = await Promise.all([digest(secret),digest(token[1])]);
  let diff=0; for(let i=0;i<a.length;i++) diff|=a[i]^b[i]; return diff===0;
}
async function read(request, fields) {
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Invalid(415,'tipo_no_admitido');
  if(Number(request.headers.get('content-length'))>MAX) throw new Invalid(413,'solicitud_demasiado_grande');
  if(!request.body) throw new Invalid(400,'datos_invalidos');
  const reader=request.body.getReader(), bytes=new Uint8Array(MAX); let size=0;
  try { while(true) { const {done,value}=await reader.read(); if(done) break; if(size+value.byteLength>MAX){await reader.cancel();throw new Invalid(413,'solicitud_demasiado_grande');} bytes.set(value,size);size+=value.byteLength; } } finally {reader.releaseLock();}
  let p; try { p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size))); } catch {throw new Invalid(400,'json_invalido');}
  const alternatives=Array.isArray(fields[0])?fields:[fields];
  if(!p || typeof p!=='object' || Array.isArray(p) || !alternatives.some(set=>Object.keys(p).length===set.length&&set.every(k=>Object.hasOwn(p,k)))) throw new Invalid(400,'datos_invalidos');
  if(typeof p.codigo!=='string' || !(CODE.test(p.codigo) || (request.method==='POST' && SHORT.test(p.codigo.toUpperCase())))) throw new Invalid(400,'codigo_invalido');
  return p;
}
function publicationSecret(env) {
  const secret=env.V370_TRACKING_PUBLISH_TOKEN;
  if(typeof secret!=='string'||! /^[0-9a-f]{64}$/.test(secret)||secret===env.V370_APK_TOKEN?.toLowerCase()) return null;
  return secret;
}
async function rateKey(secret,ip,window) {
  const key=await crypto.subtle.importKey('raw',encode.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,encode.encode(`v370:lookup-rate:v1:${window}:${ip}`)));
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
async function limitLookup(request,env,secret,globalShort=false) {
  // Only Cloudflare's client IP header; no trust in X-Forwarded-For.
  const ip=request.headers.get('cf-connecting-ip');
  if(!ip || ip.length>64 || !/^[0-9a-f:.]+$/i.test(ip)) return fail(503,'servicio_temporalmente_no_disponible');
  const now=Date.now(), window=Math.floor(now/WINDOW_MS);
  const key=await rateKey(secret,globalShort ? "global-short-v1" : ip.toLowerCase(),window);
  // Single guarded write; a rejected request cannot increment a saturated counter.
  const row=await env.DB.prepare(`INSERT INTO seguimiento_limites (clave,ventana,intentos) VALUES (?,?,1) ON CONFLICT(clave) DO UPDATE SET intentos=seguimiento_limites.intentos+1 WHERE seguimiento_limites.ventana=excluded.ventana AND seguimiento_limites.intentos < ? RETURNING intentos`).bind(key,window,RATE_LIMIT).first();
  if(!row) return json(429,{ok:false,error:'demasiadas_consultas'},{'Retry-After':String(Math.max(1,Math.ceil(((window+1)*WINDOW_MS-now)/1000)))});
  if(!Number.isInteger(row.intentos)||row.intentos<1||row.intentos>RATE_LIMIT) throw new Error('rate_invalid');
  // Bounded opportunistic cleanup; no raw IPs, no permanent per-IP identifier.
  const cleanup=await env.DB.prepare('DELETE FROM seguimiento_limites WHERE clave IN (SELECT clave FROM seguimiento_limites WHERE ventana < ? ORDER BY ventana LIMIT 64)').bind(window).run();
  if(cleanup.success!==true) throw new Error('rate_cleanup_failed');
  return null;
}
async function lookup(request,env) {
  if(request.headers.get('origin')!==HOST) return fail(403,'origen_no_permitido');
  const secret=publicationSecret(env);
  if(!secret) return fail(503,'servicio_no_configurado');
  const limited=await limitLookup(request,env,secret);
  if(limited) return limited;
  const {codigo}=await read(request,['codigo']);
  const isShort=SHORT.test(codigo.toUpperCase());
  // Shared cap for short lookups, in addition to the existing per-IP cap.
  // Uses the same atomic counter and cleanup; no extra schema required.
  if(isShort){
    const globalLimited=await limitLookup(request,env,secret,true);
    if(globalLimited) return globalLimited;
  }
  const row=isShort
    ? await env.DB.prepare('SELECT p.estado,f.ficha_json FROM seguimiento_alias a JOIN seguimiento_publico p ON p.codigo_hash=a.codigo_hash LEFT JOIN seguimiento_ficha f ON f.codigo_hash=p.codigo_hash WHERE a.alias=? AND p.estado IS NOT NULL').bind(codigo.toUpperCase()).first()
    : await env.DB.prepare('SELECT p.estado,f.ficha_json FROM seguimiento_publico p LEFT JOIN seguimiento_ficha f ON f.codigo_hash=p.codigo_hash WHERE p.codigo_hash = ? AND p.estado IS NOT NULL').bind(await hash(codigo)).first();
  if(!row) return fail(404,'seguimiento_no_disponible');
  if(!STATES.has(row.estado)) return fail(503,'servicio_temporalmente_no_disponible');
  const result={ok:true,estado:LABEL[row.estado]??row.estado};
  if(row.ficha_json!==null&&row.ficha_json!==undefined){
    const ficha=validateProfile(JSON.parse(row.ficha_json));
    if(!ficha)throw Error('profile_invalid');
    result.ficha={...ficha,presupuesto:null,fotos:[]};
  }
  return json(200,result);
}
// Only a first name, public order reference and catalog device data. No free notes,
// contacts, serials, PINs, media URLs or storage identifiers in this phase.
function validateProfile(p){
  if(!p||typeof p!=='object'||Array.isArray(p)||!(Object.keys(p).length===4||(Object.keys(p).length===5&&Object.hasOwn(p,'diagnostico')))||!['nombre','orden','marca','modelo'].every(k=>Object.hasOwn(p,k)))return null;
  const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&v.trim()===v&&/^[\p{L}\p{M}\p{N} .()+_-]+$/u.test(v);
  if(typeof p.nombre!=='string'||p.nombre.length>60||!/^\p{L}[\p{L}\p{M}'’-]*$/u.test(p.nombre))return null;
  if(typeof p.orden!=='string'||! /^[A-Z]+-[0-9]{3,12}$/.test(p.orden)||p.orden.length>40)return null;
  if(!text(p.marca,40)||!text(p.modelo,80))return null;
  if(Object.hasOwn(p,'diagnostico')&&(typeof p.diagnostico!=='string'||!p.diagnostico.length||p.diagnostico.length>200||p.diagnostico.trim()!==p.diagnostico||/[\x00-\x08\x0B-\x1F\x7F]/.test(p.diagnostico)))return null;
  return {nombre:p.nombre,orden:p.orden,marca:p.marca,modelo:p.modelo,...(Object.hasOwn(p,'diagnostico')?{diagnostico:p.diagnostico}:{})};
}
async function publishProfile(env,{codigo,revision,ficha}){
  if(!Number.isSafeInteger(revision)||revision<1)throw new Invalid(400,'datos_invalidos');
  const value=ficha===null?null:validateProfile(ficha);
  if(ficha!==null&&!value)throw new Invalid(400,'datos_invalidos');
  const serialized=value===null?null:JSON.stringify(value), key=await hash(codigo);
  // A single guarded write prevents publishing a profile for an unknown or revoked code.
  const result=await env.DB.prepare(`INSERT INTO seguimiento_ficha (codigo_hash,revision,ficha_json)
    SELECT codigo_hash,?,? FROM seguimiento_publico WHERE codigo_hash=? AND estado IS NOT NULL
    ON CONFLICT(codigo_hash) DO UPDATE SET revision=excluded.revision,ficha_json=excluded.ficha_json
    WHERE excluded.revision>seguimiento_ficha.revision`).bind(revision,serialized,key).run();
  if(result.success!==true)throw Error('profile_write_failed');
  const row=await env.DB.prepare('SELECT f.revision,f.ficha_json FROM seguimiento_ficha f JOIN seguimiento_publico p ON p.codigo_hash=f.codigo_hash WHERE f.codigo_hash=? AND p.estado IS NOT NULL').bind(key).first();
  if(!row||row.revision!==revision||row.ficha_json!==serialized)return fail(409,'revision_en_conflicto');
  return json(200,{ok:true,revision});
}
// Short aliases are public lookup identifiers, never publication credentials.
// Only an authenticated publisher can allocate one for an already active code.
async function allocateAlias(env,codigo) {
  const key=await hash(codigo);
  const find=()=>env.DB.prepare('SELECT a.alias FROM seguimiento_alias a JOIN seguimiento_publico p ON p.codigo_hash=a.codigo_hash WHERE a.codigo_hash=? AND p.estado IS NOT NULL').bind(key).first();
  let row=await find();
  if(row) return json(200,{ok:true,alias:row.alias});
  const active=await env.DB.prepare('SELECT estado FROM seguimiento_publico WHERE codigo_hash=? AND estado IS NOT NULL').bind(key).first();
  if(!active) return fail(404,'seguimiento_no_disponible');
  for(let i=0;i<12;i++) {
    const bytes=crypto.getRandomValues(new Uint8Array(6));
    const alias=Array.from(bytes,b=>ALPHABET[b & 31]).join('');
    const result=await env.DB.prepare(`INSERT INTO seguimiento_alias(alias,codigo_hash)
      SELECT ?,codigo_hash FROM seguimiento_publico WHERE codigo_hash=? AND estado IS NOT NULL
      ON CONFLICT DO NOTHING`).bind(alias,key).run();
    if(result.success!==true) throw Error('alias_write_failed');
    row=await find();
    if(row) return json(200,{ok:true,alias:row.alias});
  }
  return fail(503,'servicio_temporalmente_no_disponible');
}
async function publish(request,env) {
  const secret=publicationSecret(env);
  if(!secret) return fail(503,'servicio_no_configurado');
  if(!await authorized(request,secret)) return fail(401,'no_autorizado');
  const payload=await read(request,[['codigo','estado','revision'],['codigo','ficha','revision'],['codigo','alias']]);
  if(Object.hasOwn(payload,'alias')) {
    if(payload.alias!==true) return fail(400,'datos_invalidos');
    return allocateAlias(env,payload.codigo);
  }
  if(Object.hasOwn(payload,'ficha'))return publishProfile(env,payload);
  const {codigo,estado,revision}=payload;
  if((estado!==null&&!STATES.has(estado))||!Number.isSafeInteger(revision)||revision<1) throw new Invalid(400,'datos_invalidos');
  const key=await hash(codigo);
  // Conditional, atomic UPSERT; a revoked code is never reactivated.
  const result=await env.DB.prepare(`INSERT INTO seguimiento_publico (codigo_hash,estado,revision,actualizado_en) VALUES (?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(codigo_hash) DO UPDATE SET estado=excluded.estado, revision=excluded.revision, actualizado_en=excluded.actualizado_en WHERE excluded.revision > seguimiento_publico.revision AND seguimiento_publico.estado IS NOT NULL`).bind(key,estado,revision).run();
  if(result.success!==true) throw new Error('write_failed');
  // An identical retry succeeds, conflicting/stale writes do not.
  const row=await env.DB.prepare('SELECT estado,revision FROM seguimiento_publico WHERE codigo_hash = ?').bind(key).first();
  if(!row) throw new Error('read_failed');
  if(row.revision!==revision || row.estado!==estado) return fail(409,'revision_en_conflicto');
  return json(200,{ok:true,revision});
}
export async function onRequest({request,env}) {
  try {
    if(!['POST','PUT'].includes(request.method)) return json(405,{ok:false,error:'metodo_no_permitido'},{Allow:'POST, PUT'});
    // No public codes in URL query strings.
    if(new URL(request.url).search) return fail(400,'datos_invalidos');
    if(!env.DB) return fail(503,'servicio_no_configurado');
    return request.method==='PUT' ? await publish(request,env) : await lookup(request,env);
  } catch(e) {
    if(e instanceof Invalid) return fail(e.status,e.message);
    return fail(503,'servicio_temporalmente_no_disponible');
  }
}
