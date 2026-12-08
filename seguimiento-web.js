// v370 11B.5: public lookup, without private credentials or local persistence.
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
  let active = null, view = null;
  const tr = (es,en) => typeof say === 'function' ? say(es,en) : (document.documentElement.lang === 'en' ? en : es);
  const render = () => {
    result.textContent = !view ? '' : view.kind === 'state' ? tr(view.state,labels.get(view.state)) : tr(...messages[view.kind]);
    result.hidden = !view;
    result.dataset.kind = view?.kind || '';
  };
  const show = (kind,state) => { view = {kind,state}; render(); };
  const reset = () => {
    if (active) active.abort();
    active = null; button.disabled = false; view = null; render();
  };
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
      if (data?.ok !== true || typeof data.estado !== 'string' || !labels.has(data.estado) || Object.keys(data).length !== 2) { show('error'); return; }
      show('state',data.estado);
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
