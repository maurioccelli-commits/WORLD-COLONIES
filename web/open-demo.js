(() => {
  'use strict';
  const KEY = 'world-colonies-open-demo-v1';
  const fmt = n => Number(n).toLocaleString('es-AR', {minimumFractionDigits:2, maximumFractionDigits:2});
  const RIVAL_CONFIG = {
    "Colonia Norte": { productionPerHour: 8, defense: 70, lands: 8 },
    "Los Guardianes": { productionPerHour: 6, defense: 85, lands: 6 },
    "Imperio Verde": { productionPerHour: 5, defense: 55, lands: 5 }
  };
  const initial = () => {
    const now = Date.now();
    return {
      wld: 250, cly: 0, score: 0, avatars: 1, selected: null, lastClaim: now,
      lands: [], attacks: {},
      rivals: Object.fromEntries(Object.entries(RIVAL_CONFIG).map(([name, config]) => [name, {
        pending: ({ "Colonia Norte": 74, "Los Guardianes": 110, "Imperio Verde": 48 })[name],
        lastAccruedAt: now,
        productionPerHour: config.productionPerHour,
        defense: config.defense,
        lands: config.lands
      }]))
    };
  };
  let state;
  try { state = JSON.parse(localStorage.getItem(KEY)) || initial(); } catch { state = initial(); }
  // Upgrade saved demo states created before rival production was time-based.
  if (!state.rivals) {
    const now = Date.now();
    state.rivals = Object.fromEntries(Object.entries(RIVAL_CONFIG).map(([name, config]) => [name, {
      pending: (state.rivalPending && state.rivalPending[name]) || 0,
      lastAccruedAt: now,
      productionPerHour: config.productionPerHour,
      defense: config.defense,
      lands: config.lands
    }]));
    delete state.rivalPending;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
  }
  for (const [name, config] of Object.entries(RIVAL_CONFIG)) {
    if (!state.rivals[name]) state.rivals[name] = {pending:0,lastAccruedAt:Date.now(),...config};
  }
  const accrueRival = name => {
    const rival = state.rivals[name];
    if (!rival) return 0;
    const now = Date.now();
    const elapsedHours = Math.max(0, now - rival.lastAccruedAt) / 3600000;
    const generated = elapsedHours * rival.productionPerHour;
    rival.pending += generated;
    rival.lastAccruedAt = now;
    return generated;
  };
  const accrueAllRivals = () => Object.keys(state.rivals).forEach(accrueRival);
  const rivalPendingNow = name => {
    accrueRival(name);
    return state.rivals[name]?.pending || 0;
  };
  const $ = id => document.getElementById(id);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
  const API_URL = 'https://world-colonies-demo-telemetry.onrender.com/api/events';
  const SESSION_KEY = 'world-colonies-demo-session-v1';
  let sessionId = localStorage.getItem(SESSION_KEY);
  if (!sessionId) {
    sessionId = (crypto.randomUUID ? crypto.randomUUID() : 'wc-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    localStorage.setItem(SESSION_KEY, sessionId);
  }
  const QUEUE_KEY = 'world-colonies-demo-event-queue-v1';
  let eventQueue = [];
  try { eventQueue = JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch { eventQueue = []; }
  const snapshot = () => ({
    wld: state.wld, cly: state.cly, score: state.score, avatars: state.avatars,
    landCount: state.lands.length, landSample: state.lands.slice(0, 40).map(x => ({id:x.id, level:x.level, spec:x.spec})),
    productionPerHour: productionRate(), pendingProduction: pending(), lastClaim: state.lastClaim
  });
  const inspectState = () => {
    const issues = [];
    const s = snapshot();
    for (const key of ['wld','cly','score','avatars','productionPerHour','pendingProduction']) {
      if (!Number.isFinite(s[key])) issues.push('non_finite_' + key);
    }
    if (s.wld < 0 || s.cly < 0 || s.score < 0 || s.avatars < 0) issues.push('negative_balance_or_count');
    const ids = state.lands.map(x => x.id);
    if (new Set(ids).size !== ids.length) issues.push('duplicate_land_ids');
    if (s.landCount > 16500) issues.push('land_supply_exceeded');
    if (state.lands.some(x => !Number.isInteger(x.level) || x.level < 1 || x.level > 10)) issues.push('invalid_land_level');
    if (state.lands.some(x => !Number.isInteger(x.id) || x.id < 1 || x.id > 16500)) issues.push('invalid_land_id');
    return issues;
  };
  let flushing = false;
  function telemetryStatus(message) { const el = $('telemetryStatus'); if (el) el.textContent = message; }
  async function flushTelemetry() {
    if (flushing || !navigator.onLine || !eventQueue.length) return;
    flushing = true; telemetryStatus('Enviando eventos de prueba…');
    try {
      while (eventQueue.length) {
        const response = await fetch(API_URL, {
          method: 'POST', mode: 'cors', headers: {'content-type':'application/json'},
          body: JSON.stringify(eventQueue[0]), keepalive: true
        });
        if (!response.ok) { telemetryStatus('Registro pendiente de sincronización.'); break; }
        eventQueue.shift();
        try { localStorage.setItem(QUEUE_KEY, JSON.stringify(eventQueue)); } catch {}
      }
    } catch { telemetryStatus('Registro pendiente; se reintentará automáticamente.'); }
    flushing = false;
    if (!eventQueue.length) telemetryStatus('Eventos sincronizados con el registro central.');
  }
  function audit(eventType, data = {}) {
    const event = {
      schemaVersion: 1, sessionId, eventId: crypto.randomUUID ? crypto.randomUUID() : 'evt-' + Date.now() + '-' + Math.random().toString(36).slice(2),
      eventType, occurredAt: new Date().toISOString(), page: 'open-demo',
      state: snapshot(), diagnostics: inspectState(), data
    };
    eventQueue.push(event);
    if (eventQueue.length > 500) eventQueue = eventQueue.slice(-500);
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(eventQueue)); } catch {}
    flushTelemetry();
  }
  function rejectAction(action, reason, details = {}) {
    audit('action_rejected', {action, reason, ...details});
    toast(reason);
  }
  window.addEventListener('online', flushTelemetry);
  window.addEventListener('error', event => audit('client_error', {message:String(event.message || 'unknown').slice(0,300), source:String(event.filename || '').slice(0,200), line:event.lineno || 0}));
  window.addEventListener('unhandledrejection', event => audit('unhandled_rejection', {reason:String(event.reason || 'unknown').slice(0,500)}));
  const owned = () => state.lands.length;
  const productionRate = () => state.lands.reduce((sum, land) => sum + (2 ** (land.level - 1)) * (land.spec === 'minera' ? 1 + 0.025 * land.level : 1), 0);
  const pending = () => productionRate() * Math.max(0, (Date.now() - state.lastClaim) / 3600000);
  const toast = msg => { const el = $('toast'); el.textContent = msg; el.style.display = 'block'; clearTimeout(toast.timer); toast.timer = setTimeout(() => el.style.display = 'none', 2400); };
  const rivalPlots = [4,5,8,11,14,17,20,21];
  const reservedPlots = [23,24];
  const getLand = id => state.lands.find(x => x.id === id);
  function status(id) { return getLand(id) ? 'owned' : reservedPlots.includes(id) ? 'reserved' : rivalPlots.includes(id) ? 'other' : 'free'; }
  function plotButton(id) {
    const s = status(id), l = getLand(id);
    const cls = s === 'owned' ? 'owned' : s === 'other' ? 'other' : s === 'reserved' ? 'reserved' : '';
    return '<button class="plot '+cls+(state.selected===id?' selected':'')+'" data-plot="'+id+'" '+(s==='reserved'?'disabled':'')+'><small>PARCELA</small><strong>#'+String(id).padStart(3,'0')+'</strong><small>'+(s==='owned'?'Nivel '+l.level:s==='other'?'Ocupada':s==='reserved'?'Premio':'Disponible')+'</small></button>';
  }
  function renderMap() {
    const visibleIds = [...new Set([...Array.from({length:24},(_,i)=>i+1), ...state.lands.map(x=>x.id)])].sort((a,b)=>a-b);
    const map = visibleIds.map(plotButton).join('');
    $('homeMap').innerHTML = map; $('landMap').innerHTML = map;
    document.querySelectorAll('[data-plot]').forEach(btn => btn.addEventListener('click', () => selectPlot(Number(btn.dataset.plot))));
  }
  function selectPlot(id) {
    state.selected = id; const l = getLand(id), s = status(id); save(); renderMap();
    const box = $('plotDetail');
    if (l) {
      const rate = (2 ** (l.level-1)) * (l.spec === 'minera' ? 1 + 0.025 * l.level : 1);
      box.innerHTML = '<h3>Tu parcela #'+id+'</h3><p>Nivel: <b>'+l.level+'/10</b></p><p>Especialización: <b>'+l.spec+'</b></p><p>Producción: <b>'+fmt(rate)+' CLY/h</b></p><p>Propietario: Mi colonia</p><button class="btn secondary" id="upgrade">Mejorar nivel · '+(l.level<10 ? 10*(2**(l.level-1))+' CLY' : 'Nivel máximo')+'</button>';
      $('upgrade')?.addEventListener('click', () => upgrade(id));
    } else if (s === 'other') box.innerHTML = '<h3>Parcela rival #'+id+'</h3><p>Propietario: Colonia rival</p><p>Defensa estimada: '+(id%3===0?80:60)+'%</p><p>Producción pendiente ficticia: '+(25+id*3)+' CLY</p>';
    else box.innerHTML = '<h3>Parcela disponible #'+id+'</h3><p>Precio: 1 WLD ficticio</p><p>Se acuñaría como NFT soulbound en el juego real; aquí solo se registra en tu estado local.</p><button class="btn" id="buyOne">Comprar esta parcela</button>';
    $('buyOne')?.addEventListener('click', () => buyLands(1,id));
  }
  window.selectDemoPlot = selectPlot;
  function renderAvatars() {
    $('avatarCount').textContent = state.avatars;
    $('avatarList').innerHTML = Array.from({length:state.avatars},(_,i)=>'<div class="item"><div><b>Avatar de combate #'+(i+1)+'</b><small>Listo para la próxima ronda</small></div><span class="tag">Activo</span></div>').join('');
    $('force').textContent = state.avatars ? Math.round(state.cly / state.avatars) + ' pts' : '0 pts';
  }
  function renderTargets() {
    accrueAllRivals();
    const names = Object.keys(state.rivals);
    $('targets').innerHTML = names.map((name,i)=>{
      const rival = state.rivals[name];
      return '<div class="item"><div><b>'+name+'</b><small>'+rival.lands+' parcelas · Producción: '+fmt(rival.productionPerHour)+' CLY/h · Pendiente: '+fmt(rival.pending)+' CLY · Defensa '+rival.defense+'%</small></div><button class="btn secondary" data-attack="'+i+'">Atacar</button></div>';
    }).join('');
    save();
    document.querySelectorAll('[data-attack]').forEach(btn => btn.addEventListener('click',()=>attack(Number(btn.dataset.attack))));
  }
  function renderRanking() {
    const rows = [
      {name:'Mi colonia', lands:owned(), score:state.score, mine:true},
      {name:'Colonia Norte',lands:8,score:1840},
      {name:'Los Guardianes',lands:6,score:1530},
      {name:'Imperio Verde',lands:5,score:1120},
      {name:'Legión del Sur',lands:4,score:870}
    ].sort((a,b)=>b.score-a.score);
    $('rankingRows').innerHTML = rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+r.name+(r.mine?' <span class="tag">Vos</span>':'')+'</td><td>'+r.lands+'</td><td><b>'+Math.floor(r.score).toLocaleString('es-AR')+'</b></td></tr>').join('');
  }
  function render() {
    $('wld').textContent = fmt(state.wld); $('cly').textContent = fmt(state.cly);
    $('landCount').textContent = owned(); $('score').textContent = Math.floor(state.score).toLocaleString('es-AR');
    $('hourly').textContent = fmt(productionRate())+' CLY'; $('buyTotal').textContent = fmt(Math.max(1,Math.min(100,Number($('quantity').value)||1)))+' WLD';
    renderMap(); renderAvatars(); renderTargets(); renderRanking();
  }
  function buyLands(quantity, chosenId) {
    quantity = Math.max(1,Math.min(100,Math.floor(Number(quantity)||1)));
    const available = [];
    if (!chosenId) { for (let id=1; id<=16500 && available.length<quantity; id++) if (status(id)==='free') available.push(id); }
    const ids = chosenId ? [chosenId] : available;
    if (ids.length !== quantity && !chosenId) return rejectAction('land_purchase', 'No hay suficientes parcelas libres en este mapa de muestra.', {quantity, available:ids.length});
    if (ids.some(id=>status(id)!=='free')) return rejectAction('land_purchase', 'Esa parcela ya no está disponible.', {quantity, plotIds:ids});
    if (state.wld < ids.length) return rejectAction('land_purchase', 'Saldo ficticio WLD insuficiente.', {quantity, cost:ids.length, balance:state.wld});
    const before = snapshot();
    state.wld -= ids.length;
    ids.forEach(id=>state.lands.push({id,level:1,spec:'común',boughtAt:Date.now()}));
    state.selected = ids[0]; save(); audit('land_purchase_simulated', {quantity:ids.length, plotIds:ids, costWld:ids.length, before, after:snapshot()}); render(); selectPlot(ids[0]); toast('Compra simulada: '+ids.length+' parcela(s). No hubo ningún pago real.');
  }
  function upgrade(id) {
    const l = getLand(id); if (!l || l.level>=10) return rejectAction('land_upgrade', 'Esta parcela ya está en nivel máximo.', {plotId:id});
    const cost = 10 * (2 ** (l.level-1));
    if (state.cly < cost) return rejectAction('land_upgrade', 'Necesitás '+cost+' CLY ficticios para mejorar.', {plotId:id, cost, balance:state.cly});
    const before = snapshot(); const previousLevel = l.level;
    state.cly -= cost; l.level++; save(); audit('land_upgrade_simulated', {plotId:id, previousLevel, newLevel:l.level, costCly:cost, before, after:snapshot()}); render(); selectPlot(id); toast('Parcela mejorada a nivel '+l.level+'.');
  }
  function claim() {
    const amount = pending(); if (amount < 0.001) return rejectAction('production_claim', 'Todavía no hay producción pendiente.', {pending:amount});
    const before = snapshot();
    state.cly += amount; state.score += amount; state.lastClaim = Date.now(); save(); audit('production_claim_simulated', {claimedCly:amount, before, after:snapshot()}); render();
    toast('Cobraste '+fmt(amount)+' CLY ficticios y sumaste puntos.');
  }
  function attack(index) {
    if (!state.avatars) return rejectAction('combat_attack', 'Necesitás al menos un avatar.');
    const names = Object.keys(state.rivals), name = names[index], rival = state.rivals[name];
    if (!rival) return rejectAction('combat_attack', 'Objetivo rival inexistente.', {index});
    const generatedSinceLastAction = accrueRival(name);
    const force = state.cly / state.avatars, defense = rival.defense;
    if (force <= defense) {
      save();
      return rejectAction('combat_attack', 'Ataque rechazado: la defensa rival ganó el empate o superó tu fuerza.', {target:name, attackForce:force, defense, generatedSinceLastAction, pendingCly:rival.pending});
    }
    const before = snapshot(), pendingBefore = rival.pending;
    const loot = pendingBefore * 0.5 * (force-defense)/force;
    rival.pending -= loot; state.cly += loot; state.score += loot;
    save(); audit('combat_attack_simulated', {target:name, attackForce:force, defense, generatedSinceLastAction, productionPerHour:rival.productionPerHour, pendingBefore, lootCly:loot, pendingAfter:rival.pending, before, after:snapshot()}); render(); toast('Ataque válido: '+fmt(loot)+' CLY ficticios acreditados.');
  }
  $('quantity').addEventListener('input',()=>{$('buyTotal').textContent=fmt(Math.max(1,Math.min(100,Number($('quantity').value)||1)))+' WLD';});
  $('buy').addEventListener('click',()=>buyLands($('quantity').value));
  $('claim').addEventListener('click',claim);
  $('advance').addEventListener('click',()=>{state.lastClaim-=3600000;save();claim();});
  $('recruit').addEventListener('click',()=>{
    if(state.wld<2.5)return rejectAction('avatar_recruit', 'Saldo ficticio WLD insuficiente.', {costWld:2.5, balance:state.wld});
    const before = snapshot(); state.wld-=2.5;state.avatars++;save();audit('avatar_recruit_simulated',{costWld:2.5,before,after:snapshot()});render();toast('Avatar de prueba reclutado.');
  });
  $('reset').addEventListener('click',()=>{
    if(!confirm('¿Reiniciar todos los datos de esta demo en este navegador?'))return;
    const before = snapshot(); state=initial();save();audit('demo_reset',{before,after:snapshot()});render();$('plotDetail').innerHTML='<h3>Seleccioná un terreno</h3><p>Acá vas a ver el número, propietario, nivel y producción.</p>';toast('Demo reiniciada.');
  });
  document.querySelectorAll('[data-view]').forEach(btn=>btn.addEventListener('click',()=>{
    document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===btn));
    document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-'+btn.dataset.view));
  }));
  document.querySelectorAll('[data-goto]').forEach(btn=>btn.addEventListener('click',()=>document.querySelector('[data-view="'+btn.dataset.goto+'"]').click()));
  accrueAllRivals();
  render();
  audit('session_started', {restoredFromLocalStorage: Boolean(localStorage.getItem(KEY))});
  setInterval(() => { accrueAllRivals(); save(); renderTargets(); }, 15000);
  setInterval(flushTelemetry, 15000);
})();