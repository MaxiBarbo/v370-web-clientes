// v370 11B.7.3R.1 — approved web tracking; only presentation, no media.
(() => {
  'use strict';
  const form = document.getElementById('tracking');
  const input = document.getElementById('code');
  const result = document.getElementById('v370-tracking-status');
  const button = form?.querySelector('button[type="submit"]');
  if (!form || !input || !result || !button) return;
  const valid = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{20}$/;
  const short = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
  const labels = new Map([
    ['Recibido','Received'], ['En diagnóstico','In diagnosis'],
    ['Presupuestado','Quote prepared'], ['En reparación','Being repaired'],
    ['Listo para retirar','Ready for pickup'], ['Entregado','Delivered'], ['Cancelado','Cancelled']
  ]);
  const messages = {
    invalid: ['Ingresá el código de 6 o 20 caracteres que te entregó el taller.','Enter the 6- or 20-character code provided by the workshop.'],
    pending: ['Consultando estado…','Checking status…'],
    missing: ['El seguimiento no está disponible para ese código. Verificalo o contactá al taller.','Tracking is unavailable for that code. Check it or contact the workshop.'],
    error: ['No pudimos consultar el estado. Volvé a intentarlo más tarde.','We could not check the status. Please try again later.'],
    limit: ['Demasiadas consultas. Intentá nuevamente más tarde.','Too many requests. Please try again later.']
  };
  // Keep the live status output for screen readers; the visual timeline is separate.
  const panel = document.createElement('div');
  panel.className = 'v370-tracking-timeline';
  panel.hidden = true;
  result.after(panel);
  const stages = [
    ['Recibido','Equipo recibido','Equipo recibido en el taller.','Your device has been received.','M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10'],
    ['En diagnóstico','En diagnóstico','Estamos evaluando tu equipo.','We are assessing your device.','M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16 M17 17l4 4'],
    ['Presupuestado','Presupuestado','El presupuesto está preparado.','Your repair quote is prepared.','M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4'],
    ['En reparación','En reparación','Estamos trabajando en tu equipo.','We are working on your device.','M14 6l4 4 3-3a6 6 0 0 1-8 8l-7 7-4-4 7-7a6 6 0 0 1 8-8z'],
    ['Listo para retirar','Listo para retirar','Tu equipo está listo para retirar.','Your device is ready for pickup.','M4 8h16v13H4z M8 8V6a4 4 0 0 1 8 0v2 M8 14l3 3 5-5'],
    ['Entregado','Entregado','Tu equipo ya fue entregado. Gracias por confiar en nosotros.','Your device has been delivered. Thank you for trusting us.','M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M7 12l3 3 7-7']
  ];
  const stageKeys=['received','diagnosis','quoted','repair','ready','delivered'];
  const node = (tag,cls,text) => {
    const e = document.createElement(tag); if(cls) e.className=cls;
    if(text!==undefined) e.textContent=text; return e;
  };
  const glyph = path => {
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    const p=document.createElementNS(ns,'path'); p.setAttribute('d',path); svg.append(p); return svg;
  };
  // Accept the existing API's empty media placeholders for compatibility only.
  let active=null,view=null;
  const tr=(es,en)=>typeof say==='function'?say(es,en):(document.documentElement.lang==='en'?en:es);
  const bounded=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
  const profile=data=>{
    if(!data||typeof data!=='object'||Array.isArray(data))return null;
    const keys=['nombre','orden','marca','modelo'];
    const own=k=>Object.prototype.hasOwnProperty.call(data,k);
    const hasDiagnosis=own('diagnostico');
    if(hasDiagnosis&&!bounded(data.diagnostico,200))return null;
    const n=Object.keys(data).length-(hasDiagnosis?1:0);
    if(!keys.every(own)||!(n===4||(n===6&&own('presupuesto')&&own('fotos')&&data.presupuesto===null&&Array.isArray(data.fotos)&&data.fotos.length===0)))return null;
    if(!bounded(data.nombre,60)||!bounded(data.orden,40)||!bounded(data.marca,40)||!bounded(data.modelo,80))return null;
    return {nombre:data.nombre,orden:data.orden,marca:data.marca,modelo:data.modelo,diagnostico:hasDiagnosis?data.diagnostico:null};
  };
  const marker=(path,cls)=>{const e=node('span',cls);e.append(glyph(path));return e;};
  const drawTimeline=()=>{
    const diagnosis=document.getElementById('v370-public-diagnosis');
    if(diagnosis){
      diagnosis.replaceChildren();
      diagnosis.hidden=view?.kind!=='state';
      if(!diagnosis.hidden)diagnosis.append(node('h3','',tr('Diagnóstico técnico','Technical diagnosis')),node('p','',view.ficha?.diagnostico||tr('Aún no hay un diagnóstico registrado.','No diagnosis has been recorded yet.')));
    }
    panel.replaceChildren();
    panel.hidden=view?.kind!=='state'; if(panel.hidden)return;
    const current=stages.findIndex(s=>s[0]===view.state),f=view.ficha;
    // The identity card remains in place, even for a status-only order.
    // Never invent customer or device data; the API is the only source.
    const head=node('div','v370-track-identity'+(f?'':' is-unavailable'));
    const who=node('div','v370-track-who');
    who.append(node('strong','',f?tr('Hola, ','Hello, ')+f.nombre:tr('Cliente','Customer')),
      node('span','',f?tr('Orden ','Order ')+f.orden:tr('Orden: no disponible','Order: unavailable')));
    const device=node('div','v370-track-device');
    const phone=()=>glyph('M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M10 18h4');
    const brandName=f?.marca.trim().toLowerCase()||'';
    // Same bundled SVG files used by the existing brands section in app.js.
    // A fixed allowlist prevents server data from supplying any URL.
    const brandAssets=new Map([['apple','apple'],['iphone','apple'],['samsung','samsung'],['motorola','motorola'],['xiaomi','xiaomi']]);
    const slug=brandAssets.get(brandName);
    if(slug){
      const img=node('img','v370-track-brand');img.alt='';img.src='assets/'+slug+'.svg';
      img.addEventListener('error',()=>{if(img.parentNode===device)img.replaceWith(phone());},{once:true});
      device.append(img);
    }else device.append(phone());
    const deviceText=node('span','v370-track-device-text');
    if(f){
      const brand=slug==='apple'?'Apple':f.marca;
      let model=f.modelo;
      // Avoid duplicate brand names when the catalog already includes them.
      if(model.toLowerCase().startsWith(brand.toLowerCase()+' '))model=model.slice(brand.length+1);
      if(brandName!=='iphone'&&model.toLowerCase().startsWith(brandName+' '))model=model.slice(brandName.length+1);
      deviceText.append(node('span','v370-track-brand-name',brand),node('strong','v370-track-model',model));
    }else deviceText.append(node('span','v370-track-brand-name',tr('Equipo','Device')),node('strong','v370-track-model',tr('No disponible','Unavailable')));
    device.append(deviceText);head.append(who,device);panel.append(head);
    if(!f)panel.append(node('p','v370-track-profile-note',tr('Los datos del cliente y del equipo aún no están disponibles.','Customer and device details are not available yet.')));
    const hero=node('div','v370-track-hero'+(current<0?' is-cancelled':''));
    hero.setAttribute('data-v370-stage',current<0?'cancelled':stageKeys[current]);
    const desc=node('div','v370-track-hero-copy');
    desc.append(node('h3','',tr(view.state,labels.get(view.state))),node('p','',current<0?tr('La reparación fue cancelada. Contactanos para más información.','The repair was cancelled. Contact us for more information.'):tr(stages[current][2],stages[current][3])));
    hero.append(marker(current<0?'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M8 8l8 8 M16 8l-8 8':stages[current][4],'v370-track-hero-icon'),desc);panel.append(hero);
    const lower=node('div','v370-track-lower');
    if(current>=0){
      const list=node('ol','v370-track-steps');
      for(let i=0;i<stages.length;i++){
        const [state,es,,,path]=stages[i];const li=node('li','v370-track-step'+(i===current?' is-current':i<current?' is-before has-progress':' is-after'));
        if(i===current){li.setAttribute('data-v370-stage',stageKeys[i]);li.setAttribute('aria-current','step');}
        li.append(marker(path,'v370-track-marker'),node('strong','v370-track-label',tr(i===0?'Recepcionado':es,labels.get(state))));
        const dot=node('span','v370-track-position');dot.setAttribute('aria-hidden','true');li.append(dot);list.append(li);
      }
      lower.append(list);
    }
    panel.append(lower);
    if(current>=0)panel.append(node('p','v370-track-note',tr('Las etapas son orientativas.','Stages are indicative.')));
    const contact=document.getElementById('header-whatsapp');
    if(contact?.href&&/^https:\/\/wa\.me\/\d+/.test(contact.href)){const link=node('a','v370-track-contact');link.append(glyph('M21 11.5a9 9 0 0 1-13.3 7.9L3 21l1.6-4.6A9 9 0 1 1 21 11.5z M9 7l-1 2c1 3 3 5 6 6l2-1'));link.append(node('span','',tr('Contactar al taller','Contact the workshop')));link.href=contact.href;link.target='_blank';link.rel='noopener noreferrer';panel.append(link);}
  };
  const render=()=>{
    result.textContent=!view?'':view.kind==='state'?tr(view.state,labels.get(view.state)):tr(...messages[view.kind]);
    result.hidden=!view;result.dataset.kind=view?.kind||'';drawTimeline();
  };
  const show=(kind,state,ficha=null,short=false)=>{view={kind,state,ficha,short};render();};
  const reset=()=>{if(active)active.abort();active=null;button.disabled=false;view=null;render();};
  const normalize = raw => {
    const compact = raw.trim().toUpperCase().replace(/[\s-]/g,'');
    return short.test(compact) ? compact : valid.test(compact) ? compact.match(/.{4}/g).join('-') : null;
  };
  input.addEventListener('input',reset);
  form.addEventListener('reset',reset);
  // The legacy preview assigned a submit handler. This module owns the lookup.
  form.onsubmit = null;
  form.addEventListener('submit',async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    if (active) return;
    const codigo = normalize(input.value);
    if (!codigo) { show('invalid'); input.focus(); return; }
    input.value = codigo;
    const controller = new AbortController(); active = controller;
    button.disabled = true; show('pending');
    const timer = setTimeout(() => controller.abort(),15000);
    try {
      const response = await fetch('/api/seguimiento',{
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({codigo}), credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal
      });
      if (active !== controller) return;
      if (response.status === 404) { show('missing'); return; }
      if (response.status === 429) { show('limit'); return; }
      if (!response.ok) { show('error'); return; }
      const data = await response.json();
      if (active !== controller) return;
      if(data?.ok!==true||typeof data.estado!=='string'||!labels.has(data.estado)){show('error');return;}
      const keys=Object.keys(data);const ficha=keys.length===3&&keys.includes('ficha')?profile(data.ficha):null;
      if(keys.length!==2&&!ficha){show('error');return;}
      show('state',data.estado,ficha,short.test(codigo));
    } catch (_) {
      if (active === controller) show('error');
    } finally {
      clearTimeout(timer);
      if (active === controller) { active = null; button.disabled = false; }
    }
  },true);
  // app.js changes language synchronously; refresh only our own result.
  document.getElementById('language')?.addEventListener('click',() => queueMicrotask(render));
  render();
})();
