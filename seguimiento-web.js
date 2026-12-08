// v370 11B.7: vertical tracking interface, compatible with the state-only API.
(() => {
  'use strict';
  const form = document.getElementById('tracking');
  const input = document.getElementById('code');
  const result = document.getElementById('v370-tracking-status');
  const button = form?.querySelector('button[type="submit"]');
  if (!form || !input || !result || !button) return;
  const valid = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{20}$/;
  const labels = new Map([
    ['Recibido','Received'], ['En diagnóstico','In diagnosis'],
    ['Presupuestado','Quote prepared'], ['En reparación','Being repaired'],
    ['Listo para retirar','Ready for pickup'], ['Entregado','Delivered'], ['Cancelado','Cancelled']
  ]);
  const messages = {
    invalid: ['Ingresá el código completo de 20 caracteres que te entregó el taller.','Enter the complete 20-character code provided by the workshop.'],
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
  const node = (tag,cls,text) => {
    const e = document.createElement(tag); if(cls) e.className=cls;
    if(text!==undefined) e.textContent=text; return e;
  };
  const glyph = path => {
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    const p=document.createElementNS(ns,'path'); p.setAttribute('d',path); svg.append(p); return svg;
  };
  // Optional profile is supplied only by the future authorized API; never inferred.
  // Private assets are requested on demand via POST, never by a public URL.
  const layout = form.parentElement;
  const gallery = node('aside','glass v370-track-gallery'); gallery.hidden=true;
  if(layout?.classList?.contains('tracking-layout')) layout.insertBefore(gallery,document.getElementById('ubicacion'));
  else panel.after(gallery);
  let active=null,view=null,photosOpen=false,pdfOpen=false,photoIndex=0;
  const tr=(es,en)=>typeof say==='function'?say(es,en):(document.documentElement.lang==='en'?en:es);
  const files=new Map();
  const controllers=new Map();
  const assetId=/^[a-zA-Z0-9_-]{1,80}$/;
  const bounded=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n;
  const profile=data=>{
    if(!data||typeof data!=='object'||Array.isArray(data))return null;
    const keys=['nombre','orden','marca','modelo','presupuesto','fotos'];
    if(Object.keys(data).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(data,k)))return null;
    if(!bounded(data.nombre,60)||!bounded(data.orden,40)||!bounded(data.marca,40)||!bounded(data.modelo,80))return null;
    if(data.presupuesto!==null&&(!bounded(data.presupuesto,80)||!assetId.test(data.presupuesto)))return null;
    if(!Array.isArray(data.fotos)||data.fotos.length>12||data.fotos.some(id=>!bounded(id,80)||!assetId.test(id))||new Set(data.fotos).size!==data.fotos.length)return null;
    if(data.fotos.includes(data.presupuesto))return null;
    return data;
  };
  const release=(kind)=>{
    for(const [key,c] of controllers){if(!kind||key.startsWith(kind+':')){c.abort();controllers.delete(key);}}
    for(const [key,f] of files){if(!kind||key.startsWith(kind+':')){if(f.url)URL.revokeObjectURL(f.url);files.delete(key);}}
  };
  const load=async(kind,id)=>{
    const key=kind+':'+id;
    if(files.has(key)||controllers.has(key))return;
    const current=view, c=new AbortController(); controllers.set(key,c);
    const timer=setTimeout(()=>c.abort(),15000);
    try{
      const r=await fetch('/api/seguimiento/archivo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({codigo:current.codigo,archivo:id}),credentials:'same-origin',cache:'no-store',redirect:'error',signal:c.signal});
      if(!r.ok)throw Error('asset');
      const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
      if(kind==='pdf'?type!=='application/pdf':!['image/jpeg','image/png','image/webp'].includes(type))throw Error('type');
      const limit=kind==='pdf'?20*1024*1024:8*1024*1024;
      const declared=Number(r.headers.get('content-length')||0);
      if(declared>limit)throw Error('size');
      const blob=await r.blob(); if(!blob.size||blob.size>limit)throw Error('size');
      if(view!==current||controllers.get(key)!==c)return;
      if(c.signal.aborted)throw Error('timeout');
      files.set(key,{url:URL.createObjectURL(blob)});
    }catch(_){if(view===current&&controllers.get(key)===c)files.set(key,{error:true});}
    finally{clearTimeout(timer);if(controllers.get(key)===c){controllers.delete(key);if(view===current)drawTimeline();}}
  };
  const control=(cls,label,fn)=>{const e=node('button',cls,label);e.type='button';e.addEventListener('click',fn);return e;};
  const marker=(path,cls)=>{const e=node('span',cls);e.append(glyph(path));return e;};
  const assetError=(kind,id)=>control('v370-track-retry',tr('No se pudo abrir. Reintentar','Could not open. Retry'),()=>{files.delete(kind+':'+id);drawTimeline();});
  const drawTimeline=()=>{
    const focused=document.activeElement;const focusId=focused?.id;
    const previousFrame=typeof panel.querySelector==='function'?panel.querySelector('.v370-track-pdf iframe'):null;
    panel.replaceChildren(); gallery.replaceChildren(); gallery.hidden=true;
    panel.hidden=view?.kind!=='state'; if(panel.hidden)return;
    const current=stages.findIndex(s=>s[0]===view.state),f=view.ficha;
    if(f){
      const head=node('div','v370-track-identity');
      const who=node('div','v370-track-who');who.append(node('strong','',tr('Hola, ','Hello, ')+f.nombre),node('span','',tr('Orden ','Order ')+f.orden));
      const device=node(f.fotos.length?'button':'div','v370-track-device');
      if(f.fotos.length){device.type='button';device.id='v370-track-device-toggle';device.setAttribute('aria-expanded',String(photosOpen));device.setAttribute('aria-controls','v370-reception-gallery');device.addEventListener('click',()=>{photosOpen=!photosOpen; if(!photosOpen)release('photo');drawTimeline();});}
      // Reuse existing brand assets when present, otherwise use a neutral phone icon.
      const brandName=f.marca.trim().toLowerCase();
      const known=typeof document.querySelectorAll==='function'?[...document.querySelectorAll('.brand img')].find(img=>(img.alt||'').trim().toLowerCase()===brandName):null;
      if(known){const img=node('img','v370-track-brand');img.src=known.getAttribute('src');img.alt='';device.append(img);}
      else if(brandName==='apple'){
        const svg=glyph('M17.05 12.54c.03 3.08 2.7 4.1 2.73 4.12-.02.07-.43 1.48-1.42 2.94-.86 1.26-1.75 2.51-3.16 2.54-1.38.02-1.82-.82-3.4-.82-1.57 0-2.06.79-3.37.84-1.36.05-2.38-1.36-3.25-2.61-1.77-2.56-3.13-7.24-1.31-10.4.9-1.57 2.51-2.56 4.25-2.59 1.33-.03 2.58.89 3.39.89.81 0 2.33-1.1 3.93-.94.67.03 2.55.27 3.76 2.04-.1.06-2.24 1.31-2.22 3.99zM14.4 4.82c.72-.87 1.2-2.08 1.07-3.28-1.04.04-2.3.69-3.05 1.57-.67.77-1.26 2.01-1.1 3.19 1.16.09 2.36-.59 3.08-1.48z');svg.setAttribute('class','v370-track-apple');device.append(svg);
      }else device.append(glyph('M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M10 18h4'));
      const deviceText=node('span','v370-track-device-text');deviceText.append(node('strong','',f.modelo.toLowerCase().startsWith(brandName+' ')?f.modelo:f.marca+' '+f.modelo));
      if(f.fotos.length)deviceText.append(node('small','',photosOpen?tr('Ocultar fotos','Hide photos'):tr('Ver fotos','View photos')));
      device.append(deviceText);if(f.fotos.length)device.append(glyph(photosOpen?'M6 15l6-6 6 6':'M6 9l6 6 6-6'));
      head.append(who,device);panel.append(head);
    }
    const hero=node('div','v370-track-hero'+(current<0?' is-cancelled':''));
    const desc=node('div','v370-track-hero-copy');
    desc.append(node('h3','',tr(view.state,labels.get(view.state))),node('p','',current<0?tr('La reparación fue cancelada. Contactanos para más información.','The repair was cancelled. Contact us for more information.'):tr(stages[current][2],stages[current][3])));
    hero.append(marker(current<0?'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M8 8l8 8 M16 8l-8 8':stages[current][4],'v370-track-hero-icon'),desc);panel.append(hero);
    const lower=node('div','v370-track-lower'+(f?.presupuesto?' has-pdf':''));
    if(current>=0){
      const list=node('ol','v370-track-steps');
      for(let i=0;i<stages.length;i++){
        const [state,es,,,path]=stages[i];const li=node('li','v370-track-step'+(i===current?' is-current':i<current?' is-before has-progress':' is-after'));
        if(i===current)li.setAttribute('aria-current','step');
        li.append(marker(path,'v370-track-marker'),node('strong','v370-track-label',tr(i===0?'Recepcionado':es,labels.get(state))));list.append(li);
      }
      lower.append(list);
    }
    if(f?.presupuesto){
      const quote=node('div','v370-track-quote');const toggle=control('v370-track-quote-toggle','',()=>{pdfOpen=!pdfOpen;if(!pdfOpen)release('pdf');drawTimeline();});
      toggle.id='v370-track-quote-toggle';toggle.setAttribute('aria-expanded',String(pdfOpen));toggle.setAttribute('aria-controls','v370-track-pdf');
      const label=node('span','');label.append(node('strong','',tr('Presupuesto de reparación','Repair estimate')),node('small','',pdfOpen?tr('Ocultar presupuesto','Hide estimate'):tr('Ver presupuesto','View estimate')));
      toggle.append(glyph('M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4'),label);quote.append(toggle);
      if(pdfOpen){const viewer=node('div','v370-track-pdf');viewer.id='v370-track-pdf';const file=files.get('pdf:'+f.presupuesto);
        if(file?.url){const frame=previousFrame?.src===file.url?previousFrame:node('iframe','');frame.title=tr('Presupuesto PDF','PDF estimate');frame.src=file.url;viewer.append(frame);const download=node('a','v370-track-download',tr('Descargar PDF','Download PDF'));download.href=file.url;download.download='presupuesto.pdf';viewer.append(download);}
        else if(file?.error)viewer.append(assetError('pdf',f.presupuesto));else{viewer.append(node('p','',tr('Cargando PDF…','Loading PDF…')));void load('pdf',f.presupuesto);}
        quote.append(viewer);
      }lower.append(quote);
    }
    panel.append(lower);
    if(current>=0)panel.append(node('p','v370-track-note',tr('Las etapas son orientativas.','Stages are indicative.')));
    const contact=document.getElementById('header-whatsapp');
    if(contact?.href&&/^https:\/\/wa\.me\/\d+/.test(contact.href)){const link=node('a','v370-track-contact');link.append(glyph('M21 11.5a9 9 0 0 1-13.3 7.9L3 21l1.6-4.6A9 9 0 1 1 21 11.5z M9 7l-1 2c1 3 3 5 6 6l2-1'));link.append(node('span','',tr('Contactar al taller','Contact the workshop')));link.href=contact.href;link.target='_blank';link.rel='noopener noreferrer';panel.append(link);}
    if(f?.fotos.length&&photosOpen){
      gallery.id='v370-reception-gallery';gallery.hidden=false;
      const heading=control('v370-track-gallery-head',tr('Fotos del equipo (recepción)','Device intake photos')+'  ×',()=>{photosOpen=false;release('photo');drawTimeline();});gallery.append(heading);
      const selected=f.fotos[photoIndex],file=files.get('photo:'+selected),main=node('div','v370-track-photo-main');
      if(file?.url){const img=node('img','');img.src=file.url;img.alt=tr('Foto de recepción ','Intake photo ')+(photoIndex+1);main.append(img);}else if(file?.error)main.append(assetError('photo',selected));else main.append(node('p','',tr('Cargando foto…','Loading photo…')));
      gallery.append(main);const thumbs=node('div','v370-track-thumbs');
      f.fotos.forEach((id,i)=>{const thumb=control('v370-track-thumb'+(i===photoIndex?' is-selected':''),'',()=>{photoIndex=i;drawTimeline();});thumb.id='v370-track-thumb-'+i;thumb.setAttribute('aria-label',tr('Ver foto ','View photo ')+(i+1));thumb.setAttribute('aria-pressed',String(i===photoIndex));const asset=files.get('photo:'+id);if(asset?.url){const img=node('img','');img.src=asset.url;img.alt='';thumb.append(img);}else thumb.textContent=String(i+1);thumbs.append(thumb);});
      gallery.append(thumbs,node('p','v370-track-photo-count',(photoIndex+1)+tr(' de ',' of ')+f.fotos.length));
      // Load selected image and thumbnails only after opening.
      for(const id of f.fotos)void load('photo',id);
    }
    if(focusId&&focusId.startsWith('v370-track-'))document.getElementById(focusId)?.focus({preventScroll:true});
  };
  const render=()=>{
    result.textContent=!view?'':view.kind==='state'?tr(view.state,labels.get(view.state)):tr(...messages[view.kind]);
    result.hidden=!view;result.dataset.kind=view?.kind||'';drawTimeline();
  };
  const show=(kind,state,ficha=null,codigo=null)=>{release();photosOpen=false;pdfOpen=false;photoIndex=0;view={kind,state,ficha,codigo};render();};
  const reset=()=>{if(active)active.abort();active=null;button.disabled=false;release();photosOpen=false;pdfOpen=false;photoIndex=0;view=null;render();};
  const normalize = raw => {
    const compact = raw.trim().toUpperCase().replace(/[\s-]/g,'');
    return valid.test(compact) ? compact.match(/.{4}/g).join('-') : null;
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
      show('state',data.estado,ficha,codigo);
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
