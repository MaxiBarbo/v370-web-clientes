// v370: envio exclusivo del formulario publico. No contiene claves privadas.
(() => {
 const form = $('request');
 const status = $('v370-web-status');
 const widget = $('v370-turnstile');
 let pending = null;
 let scriptPromise;
 const message = (es,en) => say(es,en);
 function loadTurnstile() {
  if (window.turnstile?.render) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve,reject) => {
   const script = document.createElement('script');
   script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
   script.async=true;
   const timer=setTimeout(()=>fail(),15000);
   function fail(){clearTimeout(timer);script.remove();reject(new Error('verification'));}
   script.onerror=fail;
   script.onload=()=>{
    if (!window.turnstile?.render) return fail();
    clearTimeout(timer);resolve(window.turnstile);
   };
   document.head.append(script);
  }).catch(error=>{scriptPromise=undefined;throw error;});
  return scriptPromise;
 }
 async function challenge() {
  const ts=await loadTurnstile();
  let id,timer;
  try {
   return await new Promise((resolve,reject)=>{
    const fail=()=>reject(new Error('verification'));
    timer=setTimeout(fail,120000);
    id=ts.render(widget,{
     sitekey:widget.dataset.sitekey,action:'consulta_web',theme:'auto',
     size:'flexible',appearance:'interaction-only',retry:'never',
     'refresh-expired':'never','refresh-timeout':'never',
     callback:token=>token?resolve(token):fail(),
     'error-callback':fail,'expired-callback':fail,'timeout-callback':fail,
     'unsupported-callback':fail
    });
   });
  } finally {
   clearTimeout(timer);
   if(id!=null)try{ts.remove(id);}catch(_){/* widget already removed */}
  }
 }
 function payload() {
  const optional=id=>$(id).value.trim()?$(id).value:null;
  return {marca:$('brand').value,modelo:$('unknown').checked?null:optional('model'),
   modelo_desconocido:$('unknown').checked,sintomas:[...selected],
   descripcion:optional('description'),nombre:$('name').value,
   telefono:$('phone').value,correo:optional('email')};
 }
 function referenceFor(data){
  const signature=JSON.stringify(data);
  if(!pending||pending.signature!==signature)pending={signature,reference:crypto.randomUUID()};
  return pending.reference;
 }
 async function send(data,referencia,token){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const response=await fetch('/api/consultas-web',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...data,referencia,turnstile_token:token}),
    credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal
   });
   const result=await response.json();
   if(!response.ok||result.ok!==true||result.referencia!==referencia)throw new Error('send');
   return result;
  }finally{clearTimeout(timer);}
 }
 form.addEventListener('reset',()=>{pending=null;status.textContent='';});
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy||!validate())return;
  busy=true;
  // Freeze inputs and language so the confirmation matches exactly what is sent.
  const controls=[...form.querySelectorAll('input,select,textarea,button'),$('language')];
  const disabled=controls.map(el=>el.disabled);
  controls.forEach(el=>{el.disabled=true;});
  $('review').open=true;
  try{
   const data=payload(),ref=referenceFor(data);
   status.textContent=message('Verificando el envío…','Verifying submission…');
   const token=await challenge();
   status.textContent=message('Enviando consulta…','Sending request…');
   await send(data,ref,token);
   submittedWhatsappUrl=whatsappUrl();
   summary($('success-summary'),false);
   controls.forEach((el,i)=>{el.disabled=disabled[i];});
   resetRequest();
   pending=null;
   $('request-layout').hidden=true;
   $('success').hidden=false;
   $('success-title').focus({preventScroll:true});
   $('success').scrollIntoView({block:'center',behavior:reduced.matches?'auto':'smooth'});
   status.textContent='';
  }catch(error){
   status.textContent=error?.message==='verification'
    ?message('No pudimos verificar el envío. Volvé a intentarlo. Tus datos se conservan.','Verification failed. Please retry. Your details are kept.')
    :message('No pudimos confirmar el envío. Volvé a intentarlo sin cambiar los datos.','We could not confirm submission. Retry without changing your details.');
  }finally{
   // On success resetRequest regenerates controls and resets the unknown-model state.
   if(!$('request-layout').hidden)controls.forEach((el,i)=>{el.disabled=disabled[i];});
   busy=false;
  }
 };
})();
