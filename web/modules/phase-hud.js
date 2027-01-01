let phaseHudSnapshot=null;
let phaseHudTimer=null;

function phasePermissionsFor(phase,presale=false){
 if(presale)return [
  {label:"Compra de parcelas",allowed:true},
  {label:"Cobro de producción",allowed:false},
  {label:"Mejoras",allowed:false},
  {label:"Ataques",allowed:false}
 ];
 const n=Number(phase);
 if(n===1)return [
  {label:"Compra de parcelas",allowed:true},
  {label:"Cobro de producción",allowed:true},
  {label:"Mejoras",allowed:true},
  {label:"Ataques",allowed:false}
 ];
 if(n===2)return [
  {label:"Compra de parcelas",allowed:true},
  {label:"Cobro de producción",allowed:true},
  {label:"Mejoras",allowed:true},
  {label:"Ataques",allowed:true}
 ];
 if(n===3)return [
  {label:"Compra de parcelas",allowed:true},
  {label:"Cobro de producción",allowed:false},
  {label:"Mejoras",allowed:true},
  {label:"Ataques",allowed:true}
 ];
 return [
  {label:"Compra de parcelas",allowed:false},
  {label:"Cobro de producción",allowed:false},
  {label:"Mejoras",allowed:false},
  {label:"Ataques",allowed:false}
 ];
}

function phaseHudNow(){
 if(!phaseHudSnapshot)return null;
 return Math.floor(phaseHudSnapshot.anchorTimestamp+(Date.now()-phaseHudSnapshot.anchorMs)/1000);
}

function renderPhaseHud(){
 const hud=$("phaseHud");
 if(!hud||!phaseHudSnapshot)return;
 const state=phaseHudSnapshot,now=phaseHudNow();
 const presale=state.presaleConfigured&&state.presaleDuration>0&&now>=state.presaleStart&&now<state.start;
 const upcomingPresale=state.presaleConfigured&&state.presaleDuration>0&&now<state.presaleStart;
 const phase=now<state.start?0:now>=state.end?4:now<state.phaseOneEnd?1:now<state.phaseTwoEnd?2:3;
 let title,nextAt,nextLabel;
 if(presale){
  title="PREVENTA";
  nextAt=state.start;
  nextLabel="Comienza FASE 1 en";
 }else if(upcomingPresale){
  title="PREVENTA PROGRAMADA";
  nextAt=state.presaleStart;
  nextLabel="Comienza PREVENTA en";
 }else if(phase===0){
  title="FASE 1 · PROGRAMADA";
  nextAt=state.start;
  nextLabel="Comienza FASE 1 en";
 }else if(phase===1){
  title="FASE 1";
  nextAt=state.phaseOneEnd;
  nextLabel="Comienza FASE 2 en";
 }else if(phase===2){
  title="FASE 2";
  nextAt=state.phaseTwoEnd;
  nextLabel="Comienza FASE 3 en";
 }else if(phase===3){
  title="FASE 3";
  nextAt=state.end;
  nextLabel="Finaliza la temporada en";
 }else{
  title="TEMPORADA FINALIZADA";
  nextAt=now;
  nextLabel="Etapa finalizada";
 }
 const permissions=phasePermissionsFor(phase,presale);
 const allowed=permissions.filter(item=>item.allowed);
 const blocked=permissions.filter(item=>!item.allowed);
 setText("phaseHudTitle",title);
 setText("phaseNextLabel",nextLabel);
 setText("phaseNextCountdown",timeString(Math.max(0,nextAt-now)));
 setText("phaseEndCountdown",timeString(Math.max(0,state.end-now)));
 const allowedHost=$("phaseAllowed"),blockedHost=$("phaseBlocked");
 if(allowedHost)allowedHost.innerHTML=allowed.length?allowed.map(item=>'<span class="phaseAction allowed">✓ '+item.label+'</span>').join(""):'<span class="phaseAction blocked">Ninguna acción habilitada</span>';
 if(blockedHost)blockedHost.innerHTML=blocked.length?blocked.map(item=>'<span class="phaseAction blocked">✕ '+item.label+'</span>').join(""):'<span class="phaseAction allowed">Ninguna de estas acciones está bloqueada</span>';
 const purchaseAllowed=permissions[0]?.allowed;
 const phasePermission=purchaseAllowed?"SÍ":"NO";
 const adminActivation=!state.saleConfigured?"NO VERIFICADA":state.saleStarted?"SÍ":"NO";
 let effectiveSale="Compra bloqueada por fase.";
 if(purchaseAllowed){
  if(!state.saleConfigured)effectiveSale="Contrato de venta no configurado.";
  else if(!state.saleStarted)effectiveSale="Venta todavía no activada por administración.";
  else if(state.salePaused)effectiveSale="Venta pausada por administración.";
  else if(!state.landWindowOpen)effectiveSale="Ventana de venta cerrada.";
  else effectiveSale="Compra habilitada.";
 }
 setText("phaseSaleStatus","Permiso por fase: "+phasePermission+" · Activación administrativa: "+adminActivation+" · "+effectiveSale);
 hud.classList.remove("hidden");
}

async function refreshPhaseHud(){
 if(!readProvider||!configured("seasonManager"))return;
 const id=Number(liveSeasonId||seasonId||cfg.seasonId||0);
 if(!id)return;
 const currentManager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,readProvider);
 const [block,info,boundaries,presaleDuration,presaleConfigured,landWindowOpen]=await Promise.all([
  readProvider.getBlock("latest"),
  currentManager.seasons(id),
  currentManager.phaseBoundaries(id),
  currentManager.landPresaleDuration(id),
  currentManager.landPresaleDurationConfigured(id),
  currentManager.isLandSalesWindowOpen(id)
 ]);
 const saleAddress=addr("landSale");
 const saleConfigured=configured("landSale");
 let saleStarted=false,salePaused=true;
 if(saleConfigured){
  const currentSale=new ethers.Contract(saleAddress,SALE_ABI,readProvider);
  [saleStarted,salePaused]=await Promise.all([currentSale.saleStarted(),currentSale.paused()]);
 }
 const landStats=await Promise.allSettled([
  configured("landNFT")?Promise.all([
   new ethers.Contract(addr("landNFT"),LAND_ABI,readProvider).MAX_LANDS(),
   new ethers.Contract(addr("landNFT"),LAND_ABI,readProvider).totalMinted()
  ]):Promise.reject(new Error("NFT de parcelas no configurado")),
  configured("combatAvatarNFT")?new ethers.Contract(addr("combatAvatarNFT"),AVATAR_NFT_ABI,readProvider).totalMinted():Promise.reject(new Error("NFT de avatares no configurado"))
 ]);
 if(landStats[0].status==="fulfilled"){
  setText("worldLandTotal",Number(landStats[0].value[0]).toLocaleString("es-AR"));
  setText("worldLandSold",Number(landStats[0].value[1]).toLocaleString("es-AR"));
 }else{
  setText("worldLandTotal","—");setText("worldLandSold","—");
 }
 setText("worldAvatarSold",landStats[1].status==="fulfilled"?Number(landStats[1].value).toLocaleString("es-AR"):"—");
 const start=Number(info.startTime),end=Number(info.endTime);
 const duration=Number(presaleDuration);
 phaseHudSnapshot={
  anchorTimestamp:Number(block.timestamp),anchorMs:Date.now(),
  start,end,phaseOneEnd:Number(boundaries.phaseOneEnd??boundaries[0]),
  phaseTwoEnd:Number(boundaries.phaseTwoEnd??boundaries[1]),
  presaleDuration:duration,presaleConfigured:!!presaleConfigured,
  presaleStart:start-duration,landWindowOpen:!!landWindowOpen,
  saleConfigured,saleStarted:!!saleStarted,salePaused:!!salePaused
 };
 renderPhaseHud();
}

function startPhaseHudClock(){
 if(phaseHudTimer)clearInterval(phaseHudTimer);
 phaseHudTimer=setInterval(renderPhaseHud,1000);
}
startPhaseHudClock();
