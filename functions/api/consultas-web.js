// v370: recepción exclusiva de consultas de la web pública.
const HOST = 'v370.pages.dev';
const ACTION = 'consulta_web';
const MAX_BODY = 16384;
const FIELDS = ['referencia','marca','modelo','modelo_desconocido','sintomas','descripcion','nombre','telefono','correo','turnstile_token'];
const SYMPTOMS = new Set(['No responde el táctil','Se descarga rápido','No carga','Mantenimiento','Software','Diagnóstico','No sé qué le pasa','No enciende']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLUMNS = 'id, referencia, marca, modelo, modelo_desconocido, sintomas, descripcion, nombre, telefono, correo, origen, fecha_recepcion';
class Invalid extends Error { constructor(code, status=400) { super(code); this.status=status; } }
function json(status, body, extra={}) {
  return new Response(JSON.stringify(body), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff',...extra}});
}
const fail=(status,code)=>json(status,{ok:false,error:code});
function field(x,max,required=false) {
  if (x==null && !required) return null;
  if (typeof x!=='string' || x.length>max || (required && !x.trim())) throw new Invalid('datos_invalidos');
  return x.trim() ? x : null;
}
async function readBody(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json') throw new Invalid('tipo_no_admitido',415);
  if (Number(request.headers.get('content-length'))>MAX_BODY) throw new Invalid('solicitud_demasiado_grande',413);
  if (!request.body) throw new Invalid('datos_invalidos');
  const reader=request.body.getReader(); const chunks=[]; let size=0;
  try {
    while(true) {const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BODY){await reader.cancel();throw new Invalid('solicitud_demasiado_grande',413);}chunks.push(value);}
  } finally {reader.releaseLock();}
  const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));} catch {throw new Invalid('json_invalido');}
}
function validate(p) {
  if(!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).some(k=>!FIELDS.includes(k))) throw new Invalid('datos_invalidos');
  if(typeof p.referencia!=='string'||!UUID.test(p.referencia)) throw new Invalid('referencia_invalida');
  if(typeof p.modelo_desconocido!=='boolean') throw new Invalid('datos_invalidos');
  const marca=field(p.marca,80,true), modelo=field(p.modelo,80), descripcion=field(p.descripcion,750), nombre=field(p.nombre,100,true), telefono=field(p.telefono,35,true), correo=field(p.correo,120);
  if(p.modelo_desconocido && modelo!==null) throw new Invalid('datos_invalidos');
  if(!Array.isArray(p.sintomas)||p.sintomas.length>SYMPTOMS.size||p.sintomas.some(s=>!SYMPTOMS.has(s))||new Set(p.sintomas).size!==p.sintomas.length) throw new Invalid('sintomas_invalidos');
  if(!p.sintomas.length&&!descripcion) throw new Invalid('problema_requerido');
  if(!/^[+\d().\s-]+$/.test(telefono)||telefono.replace(/\D/g,'').length<7) throw new Invalid('telefono_invalido');
  if(correo&&!/^[^\s@]+@[^\s@]+$/.test(correo.trim())) throw new Invalid('correo_invalido');
  const token=field(p.turnstile_token,2048,true);
  return {referencia:p.referencia.toLowerCase(),marca,modelo,modelo_desconocido:Number(p.modelo_desconocido),sintomas:JSON.stringify(p.sintomas),descripcion,nombre,telefono,correo,token};
}
async function authorized(request,secret) {
  if(typeof secret!=='string'||!/^[0-9a-f]{64}$/i.test(secret)) return false;
  const match=/^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('authorization')||'');
  if(!match)return false;
  const enc=new TextEncoder();
  const [a,b]=await Promise.all([secret,match[1]].map(async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))));
  let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;
}
async function verifyTurnstile(token,secret) {
  const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:token}),signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new Error('siteverify_unavailable');
  const result=await response.json();
  return result.success===true && result.hostname===HOST && result.action===ACTION;
}
async function receive(request,env) {
  if(!env.DB || typeof env.TURNSTILE_SECRET_KEY!=='string' || !env.TURNSTILE_SECRET_KEY.trim())return fail(503,'servicio_no_configurado');
  if(request.headers.get('origin')!==`https://${HOST}`)return fail(403,'origen_no_permitido');
  const p=validate(await readBody(request));
  if(!await verifyTurnstile(p.token,env.TURNSTILE_SECRET_KEY))return fail(403,'verificacion_rechazada');
  const result=await env.DB.prepare(`INSERT INTO consultas_web (referencia,marca,modelo,modelo_desconocido,sintomas,descripcion,nombre,telefono,correo) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(referencia) DO NOTHING`).bind(p.referencia,p.marca,p.modelo,p.modelo_desconocido,p.sintomas,p.descripcion,p.nombre,p.telefono,p.correo).run();
  if(result.success!==true)throw new Error('db_write_failed');
  // El mismo UUID conserva un único registro incluso si se repite el envío.
  return json(result.meta?.changes===1?201:200,{ok:true,referencia:p.referencia});
}
function integerParam(url,name,def,max) {
  const values=url.searchParams.getAll(name);if(!values.length)return def;
  if(values.length!==1||!/^\d+$/.test(values[0]))throw new Invalid('paginacion_invalida');
  const v=Number(values[0]);if(!Number.isSafeInteger(v)||v>max||(name==='limite'&&v<1))throw new Invalid('paginacion_invalida');return v;
}
async function list(request,env) {
  if(!env.DB || typeof env.V370_APK_TOKEN!=='string' || !/^[0-9a-f]{64}$/i.test(env.V370_APK_TOKEN))return fail(503,'servicio_no_configurado');
  if(!await authorized(request,env.V370_APK_TOKEN))return fail(401,'no_autorizado');
  const url=new URL(request.url),desde=integerParam(url,'desde_id',0,Number.MAX_SAFE_INTEGER),limite=integerParam(url,'limite',50,100);
  const result=await env.DB.prepare(`SELECT ${COLUMNS} FROM consultas_web WHERE id > ? ORDER BY id ASC LIMIT ?`).bind(desde,limite+1).all();
  if(result.success!==true||!Array.isArray(result.results))throw new Error('db_read_failed');
  const items=result.results.slice(0,limite).map(r=>({...r,sintomas:JSON.parse(r.sintomas),modelo_desconocido:r.modelo_desconocido===1}));
  return json(200,{ok:true,consultas:items,siguiente_desde_id:items.at(-1)?.id??desde,hay_mas:result.results.length>limite});
}
export async function onRequest({request,env}) {
  try {
    if(request.method==='POST')return await receive(request,env);
    if(request.method==='GET')return await list(request,env);
    return json(405,{ok:false,error:'metodo_no_permitido'},{Allow:'GET, POST'});
  } catch(e) {
    if(e instanceof Invalid)return fail(e.status,e.message);
    // No registrar contenido de consultas, tokens ni errores de SQL con datos.
    return fail(503,'servicio_temporalmente_no_disponible');
  }
}
