(() => {
  'use strict';
  const KEY = 'world-colonies-open-demo-v1';
  const fmt = n => Number(n).toLocaleString('es-AR', {minimumFractionDigits:2, maximumFractionDigits:2});
  const initial = () => ({
    wld: 250, cly: 0, score: 0, avatars: 1, selected: null, lastClaim: Date.now(),
    lands: [], attacks: {}, rivalPending: { "Colonia Norte": 74, "Los Guardianes": 110, "Imperio Verde": 48 }
  });
  let state;
  try { state = JSON.parse(localStorage.getItem(KEY)) || initial(); } catch { state = initial(); }
  const $ = id => document.getElementById(id);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
  const owned = () => state.lands.length;
  const productionRate = () => state.lands.reduce((sum, land) => sum + (2 ** (land.level - 1)) * (land.spec === 'minera' ? 1.25 : 1), 0);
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
      const rate = (2 ** (l.level-1)) * (l.spec === 'minera' ? 1.25 : 1);
      box.innerHTML = '<h3>Tu parcela #'+id+'</h3><p>Nivel: <b>'+l.level+'/10</b></p><p>Especialización: <b>'+l.spec+'</b></p><p>Producción: <b>'+fmt(rate)+' CLY/h</b></p><p>Propietario: Mi colonia</p><button class="btn secondary" id="upgrade">Mejorar nivel · '+(l.level<10 ? 10*(2**(l.level-1))+' CLY' : 'Nivel máximo')+'</button>';
      $('upgrade')?.addEventListener('click', () => upgrade(id));
    } else if (s === 'other') box.innerHTML = '<h3>Parcela rival #'+id+'</h3><p>Propietario: Colonia rival</p><p>Defensa estimada: '+(id%3===0?80:60)+'%</p><p>Producción pendiente ficticia: '+(25+id*3)+' CLY</p>';
    else box.innerHTML = '<h3>Parcela disponible #'+id+'</h3><p>Precio: 1 WLD ficticio</p><p>Se acuñaría como NFT soulbound en el juego real; aquí solo se registra en tu estado local.</p><button class="btn" id="buyOne">Comprar esta parcela</button>';
    $('buyOne')?.addEventListener('click', () => buyLands(1,id));
  }
  function renderAvatars() {
    $('avatarCount').textContent = state.avatars;
    $('avatarList').innerHTML = Array.from({length:state.avatars},(_,i)=>'<div class="item"><div><b>Avatar de combate #'+(i+1)+'</b><small>Listo para la próxima ronda</small></div><span class="tag">Activo</span></div>').join('');
    $('force').textContent = state.avatars ? Math.round(state.cly / state.avatars) + ' pts' : '0 pts';
  }
  function renderTargets() {
    const names = Object.keys(state.rivalPending);
    $('targets').innerHTML = names.map((name,i)=>'<div class="item"><div><b>'+name+'</b><small>Producción pendiente: '+fmt(state.rivalPending[name])+' CLY · Defensa '+[70,85,55][i]+'%</small></div><button class="btn secondary" data-attack="'+i+'">Atacar</button></div>').join('');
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
    if (ids.length !== quantity && !chosenId) return toast('No hay suficientes parcelas libres en este mapa de muestra.');
    if (ids.some(id=>status(id)!=='free')) return toast('Esa parcela ya no está disponible.');
    if (state.wld < ids.length) return toast('Saldo ficticio WLD insuficiente.');
    state.wld -= ids.length;
    ids.forEach(id=>state.lands.push({id,level:1,spec:'común',boughtAt:Date.now()}));
    state.selected = ids[0]; save(); render(); selectPlot(ids[0]); toast('Compra simulada: '+ids.length+' parcela(s). No hubo ningún pago real.');
  }
  function upgrade(id) {
    const l = getLand(id); if (!l || l.level>=10) return toast('Esta parcela ya está en nivel máximo.');
    const cost = 10 * (2 ** (l.level-1));
    if (state.cly < cost) return toast('Necesitás '+cost+' CLY ficticios para mejorar.');
    state.cly -= cost; l.level++; save(); render(); selectPlot(id); toast('Parcela mejorada a nivel '+l.level+'.');
  }
  function claim() {
    const amount = pending(); if (amount < 0.001) return toast('Todavía no hay producción pendiente.');
    state.cly += amount; state.score += amount; state.lastClaim = Date.now(); save(); render();
    toast('Cobraste '+fmt(amount)+' CLY ficticios y sumaste puntos.');
  }
  function attack(index) {
    if (!state.avatars) return toast('Necesitás al menos un avatar.');
    const names = Object.keys(state.rivalPending), name = names[index], defense = [70,85,55][index];
    const force = state.cly / state.avatars;
    if (force <= defense) return toast('Ataque rechazado: la defensa rival ganó el empate o superó tu fuerza.');
    const loot = state.rivalPending[name] * 0.5 * (force-defense)/force;
    state.rivalPending[name] -= loot; state.cly += loot; state.score += loot;
    save(); render(); toast('Ataque válido: '+fmt(loot)+' CLY ficticios acreditados.');
  }
  $('quantity').addEventListener('input',()=>{$('buyTotal').textContent=fmt(Math.max(1,Math.min(100,Number($('quantity').value)||1)))+' WLD';});
  $('buy').addEventListener('click',()=>buyLands($('quantity').value));
  $('claim').addEventListener('click',claim);
  $('advance').addEventListener('click',()=>{state.lastClaim-=3600000;save();claim();});
  $('recruit').addEventListener('click',()=>{
    if(state.wld<2.5)return toast('Saldo ficticio WLD insuficiente.');
    state.wld-=2.5;state.avatars++;save();render();toast('Avatar de prueba reclutado.');
  });
  $('reset').addEventListener('click',()=>{
    if(!confirm('¿Reiniciar todos los datos de esta demo en este navegador?'))return;
    state=initial();save();render();$('plotDetail').innerHTML='<h3>Seleccioná un terreno</h3><p>Acá vas a ver el número, propietario, nivel y producción.</p>';toast('Demo reiniciada.');
  });
  document.querySelectorAll('[data-view]').forEach(btn=>btn.addEventListener('click',()=>{
    document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===btn));
    document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-'+btn.dataset.view));
  }));
  document.querySelectorAll('[data-goto]').forEach(btn=>btn.addEventListener('click',()=>document.querySelector('[data-view="'+btn.dataset.goto+'"]').click()));
  render();
})();