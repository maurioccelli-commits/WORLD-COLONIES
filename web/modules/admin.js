const ADMIN_HEALTH_MODULES=WCAdminHealth.MODULES;
const adminHealthRecords={};
let adminHealthRunning=false;
let adminOwnerAddress=null;
let adminExecutionReady=false;
let adminSafeMode=false;
let manualPrizeCandidate=null;
let landGrantCandidate=null;
let avatarGrantCandidate=null;
let adminOperationInFlight=false;
function adminHealthContract(address,abi){return new ethers.Contract(address,abi,readProvider||provider)}
function healthStatusClass(status){return status==="OK"?"ok":status==="FALLO"?"fail":status==="DEGRADADO"?"warn":""}
function renderAdminHealth(){
 const grid=$("adminHealthGrid");if(!grid)return;
 grid.replaceChildren();
 for(const item of ADMIN_HEALTH_MODULES){
  const record=adminHealthRecords[item.key]||{status:"SIN COMPROBAR",detail:"Pendiente de revisión."};
  const card=document.createElement("article");card.className="healthItem";
  const head=document.createElement("div");head.className="healthHead";
  const title=document.createElement("b");title.textContent="Módulo de "+item.label.toLowerCase();
  const badge=document.createElement("span");badge.className="healthState "+healthStatusClass(record.status);badge.textContent=record.status;
  head.append(title,badge);
  const detail=document.createElement("div");detail.className="healthDetail";detail.textContent=record.detail||"Sin detalles.";
  const meta=document.createElement("div");meta.className="healthMeta";meta.textContent=record.checkedAt?"Última comprobación: "+new Date(record.checkedAt).toLocaleString("es-AR"):"Aún no comprobado";
  const action=document.createElement("div");action.className="healthActions";
  const button=document.createElement("button");button.className="secondary";button.textContent="Revisar";button.disabled=adminHealthRunning;button.addEventListener("click",()=>runOneHealthCheck(item.key));
  action.append(button);card.append(head,detail,meta,action);grid.append(card);
 }
 const summary=WCAdminHealth.summarize(adminHealthRecords,ADMIN_HEALTH_MODULES.map(item=>item.key));
 const summaryEl=$("adminHealthSummary");if(summaryEl)summaryEl.textContent=summary;
 const checked=$("adminHealthCheckedAt");if(checked){
  const dates=Object.values(adminHealthRecords).map(x=>x.checkedAt).filter(Boolean);
  checked.textContent=dates.length?"Última ejecución: "+new Date(Math.max(...dates)).toLocaleString("es-AR"):"Todavía no se ejecutaron comprobaciones.";
 }
}
function hideAdminPanel(){
 adminExecutionReady=false;adminOwnerAddress=null;
 manualPrizeCandidate=null;landGrantCandidate=null;avatarGrantCandidate=null;seasonCreationPreview=null;
 const pay=$("manualPrizePayBtn");if(pay)pay.disabled=true;
 const tab=$("adminTab");if(tab)tab.classList.add("hidden");
 if(document.body.classList.contains("world-view"))document.body.classList.remove("world-view");
 if($("page-admin"))$("page-admin").classList.remove("active");
 if(tab?.classList.contains("active"))switchTab("colony");
}
async function initializeAdminPanel(){
 hideAdminPanel();
 if(!wallet||!provider||!configured("seasonManager"))return false;
 try{
  const access=new ethers.Contract(addr("seasonManager"),["function owner() view returns(address)"],provider);
  const owner=await access.owner();
  adminOwnerAddress=owner;
  adminExecutionReady=false;
  adminSafeMode=false;
  const ownerIsConnected=owner.toLowerCase()===wallet.toLowerCase();
  let accessMode="propietario no autorizado";
  let authorized=false;
  const code=await provider.getCode(owner);
  if(ownerIsConnected){
   // A World App Smart Account is itself the contract owner; its bytecode
   // must not be mistaken for a project Safe requiring a separate 2-of-3 policy.
   authorized=true;adminExecutionReady=true;
   accessMode=code!=="0x"?"Smart Account propietaria conectada":"EOA propietaria conectada";
  }else if(code!=="0x"){
   try{
    const safe=new ethers.Contract(owner,["function getOwners() view returns(address[])","function getThreshold() view returns(uint256)","function getModulesPaginated(address,uint256) view returns(address[],address)"],provider);
    const [owners,threshold,modules]=await Promise.all([safe.getOwners(),safe.getThreshold(),safe.getModulesPaginated("0x0000000000000000000000000000000000000001",10)]);
    const uniqueOwners=new Set(owners.map(account=>account.toLowerCase())).size===owners.length;
    const expectedSafe=cfg.admin?.safeAddress;
    const safeAddressMatches=!expectedSafe||owner.toLowerCase()===expectedSafe.toLowerCase();
    adminExecutionReady=safeAddressMatches&&owners.length===1&&uniqueOwners&&BigInt(threshold)===1n&&modules[0].length===0;
    adminSafeMode=adminExecutionReady;
    authorized=adminExecutionReady&&owners.some(account=>account.toLowerCase()===wallet.toLowerCase());
    if(authorized)accessMode="Safe WORLD COLONIES 1/1 verificada · MetaMask propietaria";
   }catch(_){authorized=false;adminExecutionReady=false;}
  }
  if(!authorized)return false;
  $("adminTab")?.classList.remove("hidden");
  setText("adminAccessStatus","Acceso verificado: "+accessMode+(owner.toLowerCase()===wallet.toLowerCase()?". Las operaciones administrativas se firman desde la cuenta propietaria.":". Acceso de consulta; las operaciones requieren conectar la cuenta propietaria."));
  renderAdminHealth();
  refreshSeasonFinalizationStatus().catch(e=>log("Cierre de temporada: "+(e.message||String(e))));
  refreshSeasonWinnersReview().catch(e=>log("Ranking final: "+(e.message||String(e))));
  refreshPrizeAuditPanel().catch(e=>log("Auditoría de premios: "+(e.message||String(e))));
  runAllHealthChecks().catch(e=>log("Diagnóstico administrativo: "+(e.message||String(e))));
  for(const id of ["seasonTokenName","seasonTokenSymbol"]){const field=$(id);if(field&&!field.dataset.editTracking){field.addEventListener("input",()=>{field.dataset.userEdited="true";});field.dataset.editTracking="true";}}
  previewSeasonCreation().catch(()=>{});
  refreshAdminOperations().catch(e=>log("Controles modulares: "+(e.message||String(e))));
  return true;
 }catch(e){log("No se pudo verificar el acceso administrativo: "+(e.shortMessage||e.message||String(e)));return false;}
}
function updateSeasonDurationMode(){
 const preset=$("seasonDurationPreset"),wrap=$("seasonCustomDurationWrap");
 if(wrap)wrap.hidden=preset?.value!=="custom";
 previewSeasonCreation().catch(error=>setText("seasonCreatorPreview",error.message||String(error)));
}
function selectedSeasonDuration(){
 const preset=$("seasonDurationPreset");
 return WCSeasonCreator.parseDurationDays(preset?.value==="custom"?$("seasonCustomDuration")?.value:preset?.value||"15");
}
function formatSeasonTimestamp(value){
 const date=new Date(Number(value)*1000);
 if(!Number.isFinite(date.getTime()))return "timestamp Unix "+String(value);
 return date.toLocaleString("es-AR",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"});
}
function formatPhaseDuration(seconds){
 const hours=seconds/3600n,days=hours/24n,remaining=hours%24n;
 return days?days+" d "+remaining+" h":hours+" h";
}
let seasonCreationPreview=null;
async function previewSeasonCreation(){
 const button=$("prepareSeasonCreationBtn");if(button)button.disabled=true;
 try{
  if(!provider||!configured("seasonManager"))throw Error("SeasonManager o proveedor RPC no configurados.");
  const network=await provider.getNetwork();
  if(Number(network.chainId)!==480)throw Error("El creador administrativo está habilitado solo en World Chain Mainnet (480). Red actual: "+network.chainId+".");
  const c=new ethers.Contract(addr("seasonManager"),["function owner() view returns(address)","function seasonCount() view returns(uint256)","function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)","function LAND_PRESALE_DURATION() view returns(uint64)"],readProvider||provider);
  const [owner,count,block,defaultPresaleDuration]=await Promise.all([c.owner(),c.seasonCount(),(readProvider||provider).getBlock("latest"),c.LAND_PRESALE_DURATION()]);
  if(!block)throw Error("No se pudo consultar el último bloque.");
  if(!adminOwnerAddress||owner.toLowerCase()!==adminOwnerAddress.toLowerCase())throw Error("El propietario de SeasonManager cambió. Volvé a verificar el acceso administrativo.");
  const previous=count>0n?await c.seasons(count):null;
  const presaleHours=BigInt(($("seasonPresaleHours")?.value||"72").trim());
  if(presaleHours<0n||presaleHours>0xffffffffffffffffn/3600n)throw Error("La preventa debe ser una cantidad válida de horas no negativa.");
  const presaleSeconds=presaleHours*3600n;
  const configurationLead=presaleSeconds>BigInt(defaultPresaleDuration)?presaleSeconds:BigInt(defaultPresaleDuration);
   const schedule=WCSeasonCreator.buildSchedule(BigInt(block.timestamp),previous?BigInt(previous.endTime):0n,selectedSeasonDuration(),configurationLead+86400n);
  const id=BigInt(count)+1n,phase=formatPhaseDuration(schedule.phaseDurationSeconds);
  seasonCreationPreview={id,schedule,owner,chainId:BigInt(network.chainId)};
  const name=$("seasonTokenName"),symbol=$("seasonTokenSymbol");
  if(name&&!name.dataset.userEdited)name.value="WORLD COLONIES Season "+id;
  if(symbol&&!symbol.dataset.userEdited)symbol.value="WC-S"+id;
  setText("seasonCreatorPreview",[
   "Temporada propuesta: #"+id+" · duración: "+schedule.durationDays+" días.",
   "Inicio: "+formatSeasonTimestamp(schedule.startTime)+".",
   "Fase 1 · Producción: "+formatSeasonTimestamp(schedule.startTime)+" → "+formatSeasonTimestamp(schedule.phaseOneEnd)+" ("+phase+").",
   "Fase 2 · Producción + ataques: "+formatSeasonTimestamp(schedule.phaseOneEnd)+" → "+formatSeasonTimestamp(schedule.phaseTwoEnd)+" ("+phase+").",
   "Fase 3 · Guerra total: "+formatSeasonTimestamp(schedule.phaseTwoEnd)+" → "+formatSeasonTimestamp(schedule.endTime)+" ("+phase+").",
   "Cierre: "+formatSeasonTimestamp(schedule.endTime)+".",
   "Preventa de parcelas: "+presaleHours+" horas, desde "+formatSeasonTimestamp(schedule.startTime-presaleSeconds)+".",
   "Precios iniciales: parcela "+$("seasonLandPrice")?.value+" WLD · avatar "+$("seasonAvatarPrice")?.value+" WLD · escudo "+$("seasonShieldPrice")?.value+" WLD · potenciador "+$("seasonAttackBoostPrice")?.value+" WLD.",
   "Inicio calculado con 24 h de preparación y margen suficiente para configurar los parámetros antes de la preventa vigente; sin solapamiento con la temporada anterior."
  ].join("\n"));
  if(button){button.disabled=!adminExecutionReady;button.textContent=adminSafeMode?"Preparar operación en Safe":"Crear temporada";}
  return seasonCreationPreview;
 }catch(error){
  seasonCreationPreview=null;setText("seasonCreatorPreview",error.shortMessage||error.message||String(error));
  if(button)button.disabled=true;throw error;
 }
}
async function prepareSeasonCreation(){
 try{
  if(!adminExecutionReady||!wallet||!provider)throw Error("Conectá la billetera propietaria o un firmante Safe autorizado.");
  const preview=await previewSeasonCreation();
  const tokenName=($("seasonTokenName")?.value||"").trim(),tokenSymbol=($("seasonTokenSymbol")?.value||"").trim();
  if(!tokenName||!tokenSymbol)throw Error("El nombre y el símbolo del token no pueden quedar vacíos.");
  const duration=preview.schedule.durationDays.toString();
  const parseSeasonPrice=(id,label)=>{
   const raw=($(id)?.value||"").trim();
   if(!raw)throw Error("Ingresá el precio de "+label+".");
   let value;
   try{value=ethers.parseUnits(raw,18);}catch{throw Error("El precio de "+label+" no es válido; usá hasta 18 decimales.");}
   if(value<=0n)throw Error("El precio de "+label+" debe ser mayor que cero.");
   return value;
  };
  const prices=[
   parseSeasonPrice("seasonLandPrice","parcela"),
   parseSeasonPrice("seasonAvatarPrice","avatar"),
   parseSeasonPrice("seasonShieldPrice","escudo"),
   parseSeasonPrice("seasonAttackBoostPrice","potenciador")
  ];
  const managerAddress=addr("seasonManager");
  const descriptor={to:managerAddress,abi:["function createSeason(string tokenName,string tokenSymbol,uint64 startTime,uint64 durationDays) returns(uint256 seasonId,address tokenAddress)"],method:"createSeason(string,string,uint64,uint64)",args:[tokenName,tokenSymbol,preview.schedule.startTime.toString(),duration]};
  const pricesDescriptor={to:managerAddress,abi:["function setSeasonPrices(uint256 seasonId,uint256 landPrice,uint256 avatarPrice,uint256 shieldPrice,uint256 attackBoostPrice)"],method:"setSeasonPrices",args:[preview.id,...prices]};
  const presaleHours=BigInt(($("seasonPresaleHours")?.value||"72").trim());
  if(presaleHours<0n||presaleHours>0xffffffffffffffffn/3600n)throw Error("La preventa debe ser una cantidad válida de horas no negativa.");
  const presaleSeconds=presaleHours*3600n;
  const presaleDescriptor={to:managerAddress,abi:["function setLandPresaleDuration(uint256 seasonId,uint64 durationSeconds)"],method:"setLandPresaleDuration",args:[preview.id,presaleSeconds]};
  const mode=adminSafeMode?"preparar el lote Safe 1/1 para revisión y firma en Safe":"crear la temporada y fijar sus precios y preventa con la billetera propietaria";
  if(!window.confirm("Se propone la temporada #"+preview.id+" de "+duration+" días, preventa de "+presaleHours+" horas, inicio "+formatSeasonTimestamp(preview.schedule.startTime)+" y cierre "+formatSeasonTimestamp(preview.schedule.endTime)+". Precios configurables: parcela "+$("seasonLandPrice")?.value+", avatar "+$("seasonAvatarPrice")?.value+", escudo "+$("seasonShieldPrice")?.value+" y potenciador "+$("seasonAttackBoostPrice")?.value+" WLD. No se abrirán ventas ni se desplegarán módulos. ¿Confirmás "+mode+"?"))return;
  setDisabled("prepareSeasonCreationBtn",true);
  await submitAdminOperations([descriptor,pricesDescriptor,presaleDescriptor],"WORLD COLONIES · Crear temporada "+preview.id,"Crear token propio y temporada #"+preview.id+" de "+duration+" días, configurar preventa de "+presaleHours+" horas y precios WLD de parcela/avatar/escudo/potenciador antes del inicio de la preventa. Inicio "+preview.schedule.startTime+"; cierre "+preview.schedule.endTime+". Revisar calendario y precios antes de firmar.");
  if(adminSafeMode){
   setText("seasonCreatorPreview","Lote Safe 1/1 preparado para la temporada #"+preview.id+". Todavía no se creó la temporada. Descargá el JSON, abrí Safe Transaction Builder, importalo y ejecutalo con la firma de la EOA propietaria.");
  }else{
   setText("seasonCreatorPreview","Transacción enviada. Esperando confirmación y verificando el ID y token creados…");
   const c=new ethers.Contract(addr("seasonManager"),[
    "function seasonCount() view returns(uint256)",
    "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
    "function landPriceOf(uint256) view returns(uint256)",
    "function avatarPriceOf(uint256) view returns(uint256)",
    "function shieldPriceOf(uint256) view returns(uint256)",
    "function attackBoostPriceOf(uint256) view returns(uint256)",
    "function landPresaleDurationOf(uint256) view returns(uint64)"
   ],readProvider||provider);
   const countAfter=await c.seasonCount();
   if(BigInt(countAfter)!==preview.id)throw Error("La transacción se confirmó, pero seasonCount no coincide con el ID propuesto. Revisá el evento SeasonCreated antes de continuar.");
   const [created,configuredPrices,configuredPresale]=await Promise.all([
    c.seasons(preview.id),
    Promise.all([c.landPriceOf(preview.id),c.avatarPriceOf(preview.id),c.shieldPriceOf(preview.id),c.attackBoostPriceOf(preview.id)]),
    c.landPresaleDurationOf(preview.id)
   ]);
   if(configuredPrices.some((value,index)=>value!==prices[index])||configuredPresale!==presaleSeconds)throw Error("La temporada fue creada, pero la verificación on-chain de precios o preventa no coincide. No habilites las ventas; revisá la configuración.");
   setText("seasonCreatorPreview","Temporada #"+preview.id+" creada. Duración "+duration+" días · preventa "+presaleHours+" horas. Token: "+created.token+" · inicio: "+formatSeasonTimestamp(created.startTime)+" · cierre: "+formatSeasonTimestamp(created.endTime)+". Precios: parcela "+ethers.formatEther(configuredPrices[0])+" WLD · avatar "+ethers.formatEther(configuredPrices[1])+" WLD · escudo "+ethers.formatEther(configuredPrices[2])+" WLD · potenciador "+ethers.formatEther(configuredPrices[3])+" WLD. Los parámetros están verificados on-chain. Las ventas siguen cerradas y faltan desplegar/configurar los módulos.");
   log("Temporada #"+preview.id+" creada. Confirmar el token y continuar la preparación de módulos.");
  }
 }catch(error){setText("seasonCreatorPreview",error.shortMessage||error.message||String(error));setDisabled("prepareSeasonCreationBtn",false);}
}
async function runMerkleHealthProbe(key,timeout){
 if(!vault||!manager)return {configured:false,detail:"MerklePrizeVault o SeasonManager no están configurados."};
 const [seasonData,finalized,rootPublished,pool,winners,snapshotBlock,totalAllocated]=await timeout(Promise.all([
  manager.seasons(seasonId),vault.seasonFinalized(seasonId),vault.rootPublished(seasonId),
  vault.prizePool(seasonId),vault.winnerCount(seasonId),vault.snapshotBlock(seasonId),vault.totalAllocated(seasonId)
 ]));
 const latestBlock=await timeout((readProvider||provider).getBlock("latest"));
 const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
 const tokenRead=new ethers.Contract(seasonData.token,["function productionFinalized() view returns(bool)"],readProvider||provider);
 const productionFinalized=await timeout(tokenRead.productionFinalized());
 const managerCheck=adminHealthContract(addr("seasonManager"),[
  "function isModuleOperational(uint256,uint8) view returns(bool)",
  "function emergencyPaused() view returns(bool)",
  "function getModuleState(uint256,uint8) view returns(uint8)"
 ]);
 const [rankingOperational,rankingState,productionOperational,prizeOperational,claimsOperational,prizeState,claimsState,emergencyPaused]=await timeout(Promise.all([
  managerCheck.isModuleOperational(seasonId,5),managerCheck.getModuleState(seasonId,5),
  managerCheck.isModuleOperational(seasonId,2),managerCheck.isModuleOperational(seasonId,6),
  managerCheck.isModuleOperational(seasonId,7),managerCheck.getModuleState(seasonId,6),
  managerCheck.getModuleState(seasonId,7),managerCheck.emergencyPaused()
 ]));
 const labels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
 if(key==="consumables"){
  if(!combatConsumables||!combat||!manager||!sale)return {configured:false,detail:"CombatConsumables, CombatEngine, SeasonManager o venta WLD no configurados."};
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)"
  ]);
  const vaultCheck=adminHealthContract(addr("prizeVault"),["function authorizedSales(address) view returns(bool)"]);
  const [id,landAddress,consumablesManager,engine,combatLink,engineManager,shieldPrice,boostPrice,prizeBps,developmentBps,creatorBps,liquidityBps,duration,dailyLimit,wldAddress,saleWld,authorized,operational,state,emergencyPaused]=await timeout(Promise.all([
   combatConsumables.seasonId(),combatConsumables.landNFT(),combatConsumables.seasonManager(),combatConsumables.combatEngine(),combat.consumables(),combat.seasonManager(),
   combatConsumables.SHIELD_PRICE(),combatConsumables.ATTACK_BOOST_PRICE(),combatConsumables.PRIZE_BPS(),combatConsumables.DEVELOPMENT_BPS(),combatConsumables.CREATOR_BPS(),combatConsumables.LIQUIDITY_BPS(),combatConsumables.SHIELD_DURATION(),
   combatConsumables.MAX_SHIELD_USES_PER_LOCAL_DAY(),combatConsumables.wld(),sale.wld(),
   vaultCheck.authorizedSales(await combatConsumables.getAddress()),managerCheck.isModuleOperational(seasonId,9),
   managerCheck.getModuleState(seasonId,9),managerCheck.emergencyPaused()
  ]));
  if(BigInt(id)!==BigInt(seasonId)||landAddress.toLowerCase()!==addr("landNFT").toLowerCase())throw Error("CombatConsumables apunta a otra temporada o colección de parcelas.");
  if(consumablesManager.toLowerCase()!==manager.target.toLowerCase()||engineManager.toLowerCase()!==manager.target.toLowerCase()||engine.toLowerCase()!==(await combat.getAddress()).toLowerCase()||combatLink.toLowerCase()!==(await combatConsumables.getAddress()).toLowerCase())throw Error("CombatEngine y CombatConsumables no están vinculados entre sí.");
  if(BigInt(shieldPrice)===0n||BigInt(boostPrice)===0n||BigInt(duration)!==10800n||BigInt(dailyLimit)!==2n)throw Error("Los precios configurados deben ser mayores que cero y los límites del escudo deben coincidir con las reglas.");
  if(BigInt(prizeBps)+BigInt(developmentBps)+BigInt(creatorBps)+BigInt(liquidityBps)!==10000n)throw Error("El reparto de ventas de consumibles no suma 10.000 puntos básicos.");
  if(wldAddress.toLowerCase()!==saleWld.toLowerCase()||!authorized)throw Error("Los consumibles no usan el WLD de la venta de parcelas o no están autorizados en MerklePrizeVault.");
  const paused=emergencyPaused||!operational||Number(state)!==0;
  return {ok:true,degraded:paused,detail:"Escudos y potenciadores verificados. Escudo: "+ethers.formatEther(shieldPrice)+" WLD; potenciador: "+ethers.formatEther(boostPrice)+" WLD; escudo 3 h y 2 usos diarios por parcela; reparto 72,5/12,5/10/5. Módulo "+(["ACTIVE","PAUSED","DISABLED","COMPLETED"][Number(state)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"."};
 }
 if(key==="ranking"){
  const snapshot=await timeout(fetchExternalRanking(seasonId));
  return {ok:true,degraded:!rankingOperational||Number(rankingState)!==0||emergencyPaused||(!snapshot.entries.length&&ended),detail:"Indexador externo "+(rankingOperational?"operativo":"pausado")+" · módulo "+(labels[Number(rankingState)]||"DESCONOCIDO")+". Modo "+snapshot.mode+"; "+snapshot.entries.length+" entradas visibles; bloque #"+snapshot.snapshotBlock+"; producción finalizada: "+(productionFinalized?"sí":"no")+"."};
 }
 if(key==="finalization"){
  const reviewComplete=rootPublished;
  const blocked=ended&&(!productionFinalized||!rootPublished||!rankingOperational||Number(rankingState)!==0||!prizeOperational||Number(prizeState)!==0||emergencyPaused);
  return {ok:true,degraded:blocked,detail:"Temporada terminada: "+(ended?"sí":"no")+"; producción liquidada: "+(productionFinalized?"sí":"no")+"; raíz Merkle: "+(rootPublished?"publicada":"pendiente")+"; snapshot: "+snapshotBlock+"; ganadores: "+winners+"; revisión: "+(reviewComplete?"completa":rootPublished?"en curso":"no iniciada")+"; finalidad: "+(finalized?"completa":"pendiente")+"; módulo Premios "+(labels[Number(prizeState)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"."};
 }
 if(key==="prizes"){
  return {ok:true,degraded:ended&&(!productionFinalized||!rootPublished||!finalized),detail:"MerklePrizeVault operativo. Pozo: "+fmt(pool,18)+" WLD; asignación: "+fmt(totalAllocated,18)+" WLD; raíz "+(rootPublished?"publicada":"pendiente")+"; ganadores: "+winners+"; finalización: "+(finalized?"completa":"pendiente")+"."};
 }
 if(key==="rewards"){
  return {ok:true,degraded:!claimsOperational||Number(claimsState)!==0||emergencyPaused||(!finalized&&ended),detail:"Reclamaciones Merkle "+(finalized?"habilitadas":"bloqueadas hasta la finalidad")+"; módulo de cobro "+(labels[Number(claimsState)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"."};
 }
 throw Error("Comprobación Merkle desconocida.");
}

async function runHealthProbe(key){
 const timeout=async promise=>{
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("Tiempo de espera agotado (10 s).")),10000)})]);}
  finally{clearTimeout(timer);}
 };
 if(["ranking","finalization","prizes","rewards"].includes(key)){
  if(!cfg.rankingApiUrl)return {configured:false,detail:"El ranking on-chain alternativo está deshabilitado para premios. Configurá el indexador externo Merkle en web/config.js."};
  return runMerkleHealthProbe(key,timeout);
 }
 if(key==="rpc"){
  if(!readProvider&&!provider)return {configured:false,detail:"No hay proveedor RPC disponible."};
  const p=readProvider||provider;const [network,block]=await timeout(Promise.all([p.getNetwork(),p.getBlockNumber()]));
  if(Number(network.chainId)!==Number(cfg.chainId))throw Error("Red incorrecta: chain ID "+network.chainId+"; se esperaba "+cfg.chainId+".");
  return {ok:true,detail:"Red correcta (chain ID "+network.chainId+"). Bloque actual: "+block+"."};
 }

 if(key==="wallet"){
  if(!wallet||!signer||!provider)return {configured:false,detail:"No hay billetera conectada. El juego puede consultarse en modo público, pero no hay sesión de jugador."};
  const [account,network]=await timeout(Promise.all([signer.getAddress(),provider.getNetwork()]));
  if(account.toLowerCase()!==wallet.toLowerCase())throw Error("La cuenta del firmante no coincide con la billetera activa.");
  if(Number(network.chainId)!==Number(cfg.chainId))throw Error("La billetera está conectada a una red incorrecta.");
  return {ok:true,detail:"Sesión activa: "+account.slice(0,6)+"…"+account.slice(-4)+"; chain ID "+network.chainId+"."};
 }
 if(key==="tokens"){
  if(!manager)return {configured:false,detail:"SeasonManager no está configurado."};
  const info=await timeout(manager.seasons(seasonId));
  if(!info.token||info.token.toLowerCase()===zero)throw Error("La temporada no tiene un token configurado.");
  const tokenRead=new ethers.Contract(info.token,["function decimals() view returns(uint8)","function symbol() view returns(string)","function totalSupply() view returns(uint256)"],readProvider||provider);
  const [decimals,symbol,supply,code]=await timeout(Promise.all([tokenRead.decimals(),tokenRead.symbol(),tokenRead.totalSupply(),(readProvider||provider).getCode(info.token)]));
  if(code==="0x"||Number(decimals)>36||BigInt(supply)===0n||!symbol)throw Error("El contrato de token no tiene código o devuelve parámetros inválidos.");
  return {ok:true,detail:"Token de temporada "+seasonId+" operativo: "+symbol+", "+decimals+" decimales, suministro "+fmt(supply,Number(decimals))+"."};
 }
 if(key==="admin"){
  if(!configured("seasonManager"))return {configured:false,detail:"SeasonManager no está configurado."};
  const c=manager||adminHealthContract(addr("seasonManager"),["function owner() view returns(address)"]);
  const owner=await timeout(c.owner());
  const code=await timeout((readProvider||provider).getCode(owner));
  if(code==="0x")return {ok:false,detail:"El owner de SeasonManager no es una Safe desplegada; se esperaba la Safe administrativa 1/1."};
  if(cfg.admin?.safeAddress&&owner.toLowerCase()!==cfg.admin.safeAddress.toLowerCase())throw Error("SeasonManager.owner() no coincide con la Safe WORLD COLONIES configurada.");
  const safe=new ethers.Contract(owner,[
   "function getOwners() view returns(address[])",
   "function getThreshold() view returns(uint256)",
   "function getModulesPaginated(address,uint256) view returns(address[],address)"
  ],readProvider||provider);
  const [owners,threshold,modules]=await timeout(Promise.all([
   safe.getOwners(),safe.getThreshold(),safe.getModulesPaginated("0x0000000000000000000000000000000000000001",10)
  ]));
  const unique=new Set(owners.map(x=>x.toLowerCase())).size===owners.length;
  if(owners.length!==1||!unique||BigInt(threshold)!==1n||modules[0].length!==0)throw Error("La Safe administrativa debe tener un propietario único, umbral 1/1 y ningún módulo habilitado.");
  if(!owners.some(x=>x.toLowerCase()===wallet?.toLowerCase()))throw Error("La MetaMask conectada no es la propietaria de la Safe.");
  return {ok:true,detail:"Safe WORLD COLONIES verificada: propietario MetaMask autorizado, umbral 1/1 y sin módulos habilitados."};
 }
 if(key==="players"){
  if(!configured("playerRegistry"))return {configured:false,detail:"PlayerRegistry no está configurado."};
  const registry=new ethers.Contract(addr("playerRegistry"),PLAYER_REGISTRY_ABI,readProvider||provider);
  const [total,owner]=await timeout(Promise.all([registry.totalRegistered(),registry.owner()]));
  if(owner.toLowerCase()!==adminOwnerAddress.toLowerCase())throw Error("El propietario del registro no coincide con el administrador configurado.");
  return {ok:true,detail:"Registro operativo. "+total+" billeteras registradas; el registro individual es permanente."};
 }
 if(key==="adminAssets"){
  if(!configured("adminAssetController")||!adminAssetController)return {configured:false,detail:"Falta AdminAssetController."};
  const [owner,registry,landAddress,avatarAddress,controllerSeasonManager,progressionAddress]=await timeout(Promise.all([adminAssetController.owner(),adminAssetController.registry(),adminAssetController.landNFT(),adminAssetController.avatarNFT(),adminAssetController.seasonManager(),adminAssetController.progressionForSeason(seasonId)]));
  if(owner.toLowerCase()!==adminOwnerAddress.toLowerCase())throw Error("AdminAssetController no pertenece al administrador configurado.");
  if(controllerSeasonManager.toLowerCase()!==addr("seasonManager").toLowerCase()||registry.toLowerCase()!==addr("playerRegistry").toLowerCase()||landAddress.toLowerCase()!==addr("landNFT").toLowerCase()||avatarAddress.toLowerCase()!==addr("combatAvatarNFT").toLowerCase())throw Error("Las direcciones del controlador no coinciden con la configuración del juego.");
  if(progressionAddress===zero)return {ok:true,degraded:true,detail:"Controlador administrativo conectado, pero la progresión de esta temporada aún no está vinculada."};
  const progressionCheck=new ethers.Contract(progressionAddress,["function owner() view returns(address)","function adminController() view returns(address)","function seasonId() view returns(uint256)","function seasonManager() view returns(address)"],readProvider||provider);
  const [registryOwner,landController,avatarController,progressionController,progressionOwner,progressionSeason,progressionSeasonManager]=await timeout(Promise.all([
   (new ethers.Contract(registry,["function owner() view returns(address)"],readProvider||provider)).owner(),
   (new ethers.Contract(landAddress,["function adminController() view returns(address)"],readProvider||provider)).adminController(),
   (new ethers.Contract(avatarAddress,["function adminController() view returns(address)"],readProvider||provider)).adminController(),
   progressionCheck.adminController(),
   progressionCheck.owner(),
   progressionCheck.seasonId(),
   progressionCheck.seasonManager()
  ]));
  const controllerAddress=await adminAssetController.getAddress();
  if(registryOwner.toLowerCase()!==adminOwnerAddress.toLowerCase()||progressionOwner.toLowerCase()!==adminOwnerAddress.toLowerCase()||BigInt(progressionSeason)!==BigInt(seasonId)||progressionSeasonManager.toLowerCase()!==controllerSeasonManager.toLowerCase()||[landController,avatarController,progressionController].some(value=>value.toLowerCase()!==controllerAddress.toLowerCase()))throw Error("Las autorizaciones entre Safe, registro, NFT y progresión no coinciden.");
  return {ok:true,detail:"Concesiones atómicas operativas. Registro y contratos bajo Safe; parcelas nivel 1–10 y especialización común/minera/defensiva; avatares con límite por operación."};
 }
 if(key==="season"){
  if(!configured("seasonManager"))return {configured:false,detail:"Falta la dirección de SeasonManager."};
  const c=manager||adminHealthContract(addr("seasonManager"),MANAGER_ABI);
  const count=await timeout(c.seasonCount());if(BigInt(count)===0n)throw Error("SeasonManager responde, pero todavía no tiene temporadas.");
  const selected=seasonId>0?seasonId:Number(await timeout(c.nextSeasonForSale()));
  if(!selected)throw Error("No hay temporada actual o programada.");
  const state=await timeout(c.seasonState(selected));
  return {ok:true,detail:"SeasonManager operativo. Temporadas: "+count+"; temporada revisada: "+selected+"; estado on-chain: "+state+"."};
 }
 if(key==="parcels"){
  if(!configured("landNFT")||!configured("landSale"))return {configured:false,detail:"Faltan las direcciones de LandNFT o LandSale."};
  const c=land||adminHealthContract(addr("landNFT"),LAND_ABI),s=sale||adminHealthContract(addr("landSale"),SALE_ABI);
  const [total,max,started,paused]=await timeout(Promise.all([c.totalMinted(),c.MAX_LANDS(),s.saleStarted(),s.paused()]));
  return {ok:true,degraded:!started||paused,detail:"NFT responde: "+total+" de "+max+" parcelas emitidas. Venta: "+(started?(paused?"pausada":"activa"):"sin iniciar")+"."};
 }
 if(key==="avatars"){
  if(!configured("combatAvatarNFT")||!configured("combatAvatarSale"))return {configured:false,detail:"Faltan CombatAvatarNFT o CombatAvatarSale en la configuración."};
  const n=avatarNFT||adminHealthContract(addr("combatAvatarNFT"),AVATAR_NFT_ABI),s=avatarSale||adminHealthContract(addr("combatAvatarSale"),AVATAR_SALE_ABI);
  const [total,paused,autoOpen]=await timeout(Promise.all([n.totalMinted(),s.paused(),manager.activeAvatarSalesSeason()]));
  return {ok:true,degraded:paused,detail:"NFT responde: "+total+" avatares emitidos. Apertura automática en fase 2: configurada; temporada elegible: "+(Number(autoOpen)===Number(seasonId)?"sí":"todavía no")+". Venta "+(paused?"pausada":"sin pausa administrativa")+"."};
 }

 if(key==="refresh"){
  if(!refreshCoordinator||!readProvider&&!provider)return {configured:false,detail:"No hay coordinador o proveedor RPC disponible."};
  const p=readProvider||provider;
  const block=await timeout(refreshCoordinator.run("admin-health-refresh",()=>p.getBlockNumber(),{timeoutMs:10000,retries:1,retryDelayMs:250}));
  const state=refreshCoordinator.getState("admin-health-refresh");
  if(state.state!=="fresh")throw Error("El coordinador no confirmó una actualización reciente.");
  return {ok:true,detail:"Coordinador de refrescos operativo. Lectura del bloque "+block+" completada; estado "+state.state+"."};
 }
 if(key==="globe"){
  const canvas=$("worldGlobe");
  if(!canvas)return {configured:false,detail:"El lienzo del globo no está presente en esta pantalla."};
  const context=canvas.getContext("2d");
  if(!context)throw Error("El navegador no pudo crear el contexto gráfico 2D.");
  if(typeof globeState==="undefined"||globeState.points.length!==18000)throw Error("El globo no tiene las 18.000 parcelas representadas.");
  return {ok:true,detail:"Globo operativo: lienzo 2D disponible y "+globeState.points.length+" ubicaciones representadas."};
 }
 if(key==="production"){
  if(!production||!manager)return {configured:false,detail:"ProductionEngine o SeasonManager no están configurados para esta temporada."};
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)",
   "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)"
  ]);
  const [rate,id,engineManager,engineToken,engineLand,operational,emergencyPaused,moduleState,seasonData,productionFinalized,latestBlock]=await timeout(Promise.all([
   production.tokensPerLandPerHour(),production.seasonId(),production.seasonManager(),production.seasonToken(),production.landNFT(),
   managerCheck.isModuleOperational(seasonId,2),managerCheck.emergencyPaused(),managerCheck.getModuleState(seasonId,2),managerCheck.seasons(seasonId),
   production.productionFinalized(),(readProvider||provider).getBlock("latest")
  ]));
  if(BigInt(rate)===0n)throw Error("La tasa de producción configurada es cero.");
  if(BigInt(id)!==BigInt(seasonId))throw Error("ProductionEngine pertenece a otra temporada.");
  if(engineManager.toLowerCase()!==addr("seasonManager").toLowerCase())throw Error("ProductionEngine apunta a otro SeasonManager.");
  if(engineToken.toLowerCase()!==seasonData.token.toLowerCase())throw Error("ProductionEngine no está vinculado al token de la temporada.");
  if(engineLand.toLowerCase()!==addr("landNFT").toLowerCase())throw Error("ProductionEngine apunta a otro contrato de parcelas.");
  const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
  const pendingClosure=ended&&!productionFinalized;
  const paused=!productionFinalized&&(emergencyPaused||!operational||Number(moduleState)!==0||pendingClosure);
  const stateLabels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
  return {ok:true,degraded:paused,detail:"ProductionEngine y dependencias verificadas. Temporada "+id+"; tasa por parcela/hora: "+fmt(rate,tokenDecimals)+" "+tokenSymbol+"; liquidación final: "+(productionFinalized?"completa":"pendiente")+(ended?" · temporada cerrada":"")+"; módulo "+(stateLabels[Number(moduleState)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"."};
 }
 if(key==="attacks"){
  if(!combat||!manager||!production||!avatarNFT)return {configured:false,detail:"CombatEngine, ProductionEngine, AvatarNFT o SeasonManager no están configurados."};
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)",
   "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)"
  ]);
  const [windowSize,next,avatarCount,engineManager,engineSeason,engineProduction,engineToken,engineLand,engineAvatar,operational,emergencyPaused,moduleState,productionOperational,productionState,seasonData]=await timeout(Promise.all([
   combat.ATTACK_WINDOW(),combat.nextAttackId(),avatarNFT.totalMinted(),combat.seasonManager(),combat.seasonId(),
   combat.productionEngine(),combat.seasonToken(),combat.landNFT(),combat.avatarNFT(),
   managerCheck.isModuleOperational(seasonId,3),managerCheck.emergencyPaused(),managerCheck.getModuleState(seasonId,3),
   managerCheck.isModuleOperational(seasonId,2),managerCheck.getModuleState(seasonId,2),managerCheck.seasons(seasonId)
  ]));
  if(BigInt(windowSize)!==21600n||BigInt(next)===0n)throw Error("Parámetros de combate inválidos.");
  if(engineManager.toLowerCase()!==addr("seasonManager").toLowerCase()||BigInt(engineSeason)!==BigInt(seasonId))throw Error("CombatEngine apunta a otro SeasonManager o temporada.");
  if(engineProduction.toLowerCase()!==(await production.getAddress()).toLowerCase())throw Error("CombatEngine no está vinculado al ProductionEngine configurado.");
  if(engineToken.toLowerCase()!==seasonData.token.toLowerCase())throw Error("CombatEngine no está vinculado al token de la temporada.");
  if(engineLand.toLowerCase()!==addr("landNFT").toLowerCase()||engineAvatar.toLowerCase()!==addr("combatAvatarNFT").toLowerCase())throw Error("CombatEngine apunta a contratos NFT distintos de la configuración.");
  const progressionAddress=await combat.landProgression();
  if(progressionAddress===zero||await timeout((readProvider||provider).getCode(progressionAddress))==="0x")throw Error("LandProgression no está configurado o no tiene código.");
  const paused=emergencyPaused||!operational||Number(moduleState)!==0||!productionOperational||Number(productionState)!==0;
  const stateLabels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
  const dependencyState=productionOperational&&Number(productionState)===0?"Producción operativa":"Producción no operativa ("+(stateLabels[Number(productionState)]||"DESCONOCIDO")+")";
  return {ok:true,degraded:paused,detail:"CombatEngine y dependencias verificadas. Ronda fija: "+windowSize+" s; avatares emitidos: "+avatarCount+"; próximo ID: "+next+"; módulo "+(stateLabels[Number(moduleState)]||"DESCONOCIDO")+"; "+dependencyState+(emergencyPaused?" · pausa global activa":"")+"."};
 }
 if(key==="ranking"){
  if(!ranking||!manager)return {configured:false,detail:"RankingEngine no está configurado para esta temporada."};
  const [finalized,started,top,seasonData,rankToken,rankSeasonId,maxWinners]=await timeout(Promise.all([
   ranking.finalized(),ranking.finalizationStarted(),ranking.topEntries(100),manager.seasons(seasonId),
   ranking.seasonToken(),ranking.seasonId(),ranking.maxWinners()
  ]));
  if(rankToken.toLowerCase()!==seasonData.token.toLowerCase()||BigInt(rankSeasonId)!==BigInt(seasonId))throw Error("RankingEngine está vinculado a un token o temporada distintos de SeasonManager.");
  if(Number(maxWinners)!==100)throw Error("RankingEngine no tiene configuradas las 100 posiciones aprobadas.");
  const tokenRead=new ethers.Contract(seasonData.token,["function rankingScoreOf(address) view returns(uint256)","function productionFinalized() view returns(bool)"],readProvider||provider);
  const [historicalScores,productionFinalized]=await timeout(Promise.all([
   Promise.all(top.accounts.map(account=>tokenRead.rankingScoreOf(account))),tokenRead.productionFinalized()
  ]));
  for(let i=0;i<top.accounts.length;i++){
   if(BigInt(top.entryScores[i])!==BigInt(historicalScores[i]))throw Error("Puntuación histórica desincronizada en el ranking para "+top.accounts[i]+": puntaje "+top.entryScores[i]+"; puntuación on-chain "+historicalScores[i]+".");
  }
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)"
  ]);
  const [operational,emergencyPaused,moduleState,productionOperational,productionState,latestBlock]=await timeout(Promise.all([
   managerCheck.isModuleOperational(seasonId,5),managerCheck.emergencyPaused(),managerCheck.getModuleState(seasonId,5),
   managerCheck.isModuleOperational(seasonId,2),managerCheck.getModuleState(seasonId,2),
   (readProvider||provider).getBlock("latest")
  ]));
  const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
  const blocked=!finalized&&(!operational||Number(moduleState)!==0||emergencyPaused);
  const productionBlocked=!productionFinalized&&(!productionOperational||Number(productionState)!==0||emergencyPaused);
  const stateLabels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
  const detail="RankingEngine y ledger verificados. Elegibilidad sincronizada en las "+top.accounts.length+" entradas principales; producción finalizada: "+(productionFinalized?"sí":"no")+"; módulo Ranking "+(stateLabels[Number(moduleState)]||"DESCONOCIDO")+
   "; módulo Producción "+(stateLabels[Number(productionState)]||"DESCONOCIDO")+
   (emergencyPaused?" · pausa global activa":"")+
   "; ranking finalizado: "+(finalized?"sí":"no")+"; cierre iniciado: "+(started?"sí":"no")+"; temporada terminada: "+(ended?"sí":"no")+".";
  return {ok:true,degraded:blocked||productionBlocked||(ended&&(!productionFinalized||!finalized)),detail};
 }
 if(key==="finalization"){
  if(!vault||!manager)return {configured:false,detail:"PrizeVault o SeasonManager no están configurados."};
  const [seasonData,finalized,rankingAddress,progress]=await timeout(Promise.all([manager.seasons(seasonId),vault.seasonFinalized(seasonId),vault.rankingEngineOf(seasonId),vault.allocationProgress(seasonId)]));
  if(rankingAddress===zero)throw Error("No hay RankingEngine configurado para esta temporada.");
  const latestBlock=await timeout((readProvider||provider).getBlock("latest"));
  const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
  const rank=new ethers.Contract(rankingAddress,["function finalized() view returns(bool)","function winnerCount() view returns(uint256)","function heapLength() view returns(uint256)"],readProvider||provider);
  const tokenRead=new ethers.Contract(seasonData.token,["function productionFinalized() view returns(bool)"],readProvider||provider);
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)"
  ]);
  const [rankingFinalized,winners,remaining,productionFinalized,rankingOperational,rankingState,prizeOperational,prizeState,emergencyPaused]=await timeout(Promise.all([
   rank.finalized(),rank.winnerCount(),rank.heapLength(),tokenRead.productionFinalized(),
   managerCheck.isModuleOperational(seasonId,5),managerCheck.getModuleState(seasonId,5),
   managerCheck.isModuleOperational(seasonId,6),managerCheck.getModuleState(seasonId,6),
   managerCheck.emergencyPaused()
  ]));
  if(finalized&&!rankingFinalized)throw Error("PrizeVault figura finalizado, pero RankingEngine no.");
  if(rankingFinalized&&!productionFinalized)throw Error("RankingEngine figura finalizado sin que ProductionEngine haya cerrado la producción.");
  const pending=ended&&!finalized;
  const blocked=!finalized&&(!prizeOperational||Number(prizeState)!==0||emergencyPaused);
  const rankingBlocked=!rankingFinalized&&(!rankingOperational||Number(rankingState)!==0||emergencyPaused);
  const productionBlocked=ended&&!productionFinalized;
  const labels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
  const detail="Temporada terminada: "+(ended?"sí":"no")+"; producción liquidada: "+(productionFinalized?"sí":"no")+"; ranking: "+(rankingFinalized?"cerrado":"pendiente")+"; ganadores: "+winners+"; entradas restantes: "+remaining+"; módulo Ranking "+(labels[Number(rankingState)]||"DESCONOCIDO")+"; módulo Premios "+(labels[Number(prizeState)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"; cursor de reparto: "+progress.payoutCursor+"; premios: "+(finalized?"finalizados":"pendientes")+".";
  return {ok:true,degraded:pending||blocked||rankingBlocked||productionBlocked,detail};
 }
 if(key==="prizes"){
  if(!vault||!manager)return {configured:false,detail:"PrizeVault o SeasonManager no están configurados."};
  const [pool,finalized,schedule,progress,seasonData,rankingAddress]=await timeout(Promise.all([vault.prizePool(seasonId),vault.seasonFinalized(seasonId),vault.prizeScheduleLength(seasonId),vault.allocationProgress(seasonId),manager.seasons(seasonId),vault.rankingEngineOf(seasonId)]));
  if(rankingAddress===zero)throw Error("PrizeVault no tiene un RankingEngine configurado para esta temporada.");
  if(Number(schedule)!==100)throw Error("El reparto de premios no tiene las 100 posiciones aprobadas.");
  const latestBlock=await timeout((readProvider||provider).getBlock("latest"));
  const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
  const rank=new ethers.Contract(rankingAddress,["function finalized() view returns(bool)"],readProvider||provider);
  const tokenRead=new ethers.Contract(seasonData.token,["function productionFinalized() view returns(bool)"],readProvider||provider);
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)"
  ]);
  const [rankingFinalized,productionFinalized,rankingOperational,rankingState,prizeOperational,prizeState,emergencyPaused]=await timeout(Promise.all([
   rank.finalized(),tokenRead.productionFinalized(),
   managerCheck.isModuleOperational(seasonId,5),managerCheck.getModuleState(seasonId,5),
   managerCheck.isModuleOperational(seasonId,6),managerCheck.getModuleState(seasonId,6),
   managerCheck.emergencyPaused()
  ]));
  if(finalized&&!rankingFinalized)throw Error("PrizeVault figura finalizado, pero RankingEngine no.");
  if(rankingFinalized&&!productionFinalized)throw Error("RankingEngine figura finalizado sin producción liquidada.");
  const labels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
  const blocked=!finalized&&(!prizeOperational||Number(prizeState)!==0||emergencyPaused);
  const rankingBlocked=!rankingFinalized&&(!rankingOperational||Number(rankingState)!==0||emergencyPaused);
  const detail="PrizeVault responde. Pozo: "+fmt(pool,18)+" WLD; producción liquidada: "+(productionFinalized?"sí":"no")+"; ranking: "+(rankingFinalized?"cerrado":"pendiente")+"; módulo Ranking "+(labels[Number(rankingState)]||"DESCONOCIDO")+"; módulo Premios "+(labels[Number(prizeState)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"; reparto finalizado: "+(finalized?"sí":"no")+"; posiciones: "+schedule+"; avance: "+progress.nextGroupStart+" grupos, cursor de lectura "+progress.scanCursor+", cursor de pago "+progress.payoutCursor+".";
  return {ok:true,degraded:blocked||rankingBlocked||(ended&&(!productionFinalized||!finalized)),detail};
 }
 if(key==="rewards"){
  if(!vault||!ranking||!manager)return {configured:false,detail:"PrizeVault, RankingEngine o SeasonManager no están configurados para esta temporada."};
  const [finalized,rankingFinalized,pool,schedule,rankCount,seasonData]=await timeout(Promise.all([
   vault.seasonFinalized(seasonId),ranking.finalized(),vault.prizePool(seasonId),vault.prizeScheduleLength(seasonId),ranking.winnerCount(),manager.seasons(seasonId)
  ]));
  if(Number(schedule)!==100)throw Error("El reparto no contiene las 100 posiciones aprobadas.");
  if(finalized&&!rankingFinalized)throw Error("PrizeVault figura finalizado, pero RankingEngine no.");
  const managerCheck=adminHealthContract(addr("seasonManager"),[
   "function isModuleOperational(uint256,uint8) view returns(bool)",
   "function emergencyPaused() view returns(bool)",
   "function getModuleState(uint256,uint8) view returns(uint8)"
  ]);
  const [claimsOperational,claimsState,emergencyPaused]=await timeout(Promise.all([
   managerCheck.isModuleOperational(seasonId,7),managerCheck.getModuleState(seasonId,7),managerCheck.emergencyPaused()
  ]));
  const labels=["ACTIVE","PAUSED","DISABLED","COMPLETED"];
  const latestBlock=await timeout((readProvider||provider).getBlock("latest"));
  const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
  const claimsBlocked=!claimsOperational||Number(claimsState)!==0||emergencyPaused;
  return {ok:true,degraded:claimsBlocked||(!finalized&&ended),detail:"Recompensas consultables. Pozo "+fmt(pool,18)+" WLD; "+schedule+" posiciones; "+rankCount+" ganadores calculados; reparto "+(finalized?"finalizado":"pendiente")+"; módulo de cobro "+(labels[Number(claimsState)]||"DESCONOCIDO")+(emergencyPaused?" · pausa global activa":"")+"."};
 }
 throw Error("Comprobación desconocida.");
}
async function runOneHealthCheck(key){
 if(adminHealthRunning)return;
 const item=ADMIN_HEALTH_MODULES.find(x=>x.key===key);if(!item)return;
 adminHealthRunning=true;setDisabled("runAllHealthBtn",true);renderAdminHealth();
 const checkedAt=Date.now();
 try{
  const result=await runHealthProbe(key);
  adminHealthRecords[key]={status:WCAdminHealth.classify(result),detail:result.detail,checkedAt};
 }catch(e){
  adminHealthRecords[key]={status:"FALLO",detail:e.shortMessage||e.message||String(e),checkedAt};
 }
 finally{adminHealthRunning=false;setDisabled("runAllHealthBtn",false);renderAdminHealth();}
}
async function runAllHealthChecks(){
 if(adminHealthRunning)return;
 adminHealthRunning=true;setDisabled("runAllHealthBtn",true);renderAdminHealth();
 for(const item of ADMIN_HEALTH_MODULES){
  const checkedAt=Date.now();
  try{
   const result=await runHealthProbe(item.key);
   adminHealthRecords[item.key]={status:WCAdminHealth.classify(result),detail:result.detail,checkedAt};
  }catch(e){
   adminHealthRecords[item.key]={status:"FALLO",detail:e.shortMessage||e.message||String(e),checkedAt};
  }
  renderAdminHealth();
 }
 adminHealthRunning=false;setDisabled("runAllHealthBtn",false);renderAdminHealth();
}

async function inspectManualPrize(){
 try{
  throw Error("Los premios se reclaman individualmente mediante la prueba Merkle del beneficiario. Los pagos manuales y el ranking on-chain alternativo están deshabilitados.");
  if(!vault)throw Error("PrizeVault no está configurado.");
  const field=$("manualPrizeWallet"),recipient=(field?.value||"").trim();
  if(!ethers.isAddress(recipient))throw Error("Ingresá una billetera válida.");
  const [finalized,amount,claimed]=await Promise.all([
   vault.seasonFinalized(seasonId),vault.prizeAmount(seasonId,recipient),vault.prizeClaimed(seasonId,recipient)
  ]);
  manualPrizeCandidate=null;
  setDisabled("manualPrizePayBtn",true);
  if(!finalized)throw Error("El reparto de esta temporada todavía no terminó on-chain.");
  if(claimed)throw Error("Este premio ya fue entregado. No se puede pagar por segunda vez.");
  if(BigInt(amount)===0n)throw Error("Esta billetera no tiene un premio asignado en el ranking final.");
  manualPrizeCandidate={seasonId,recipient:ethers.getAddress(recipient),amount:BigInt(amount)};
  const canExecute=adminExecutionReady&&adminOwnerAddress&&wallet&&wallet.toLowerCase()===adminOwnerAddress.toLowerCase();
  setText("manualPrizeStatus","Premio verificado: "+fmt(amount,18)+" WLD. "+(canExecute?"La cuenta administradora está conectada y puede ejecutar la operación.":"Solo lectura: conectá la billetera propietaria para ejecutar el pago."));
  setDisabled("manualPrizePayBtn",!canExecute);
 }catch(e){
  manualPrizeCandidate=null;setDisabled("manualPrizePayBtn",true);
  setText("manualPrizeStatus",e.shortMessage||e.message||String(e));
 }
}
async function manualPayPrize(){
 try{
  throw Error("Los premios se reclaman individualmente mediante la prueba Merkle del beneficiario. Los pagos manuales y el ranking on-chain alternativo están deshabilitados.");
  if(!manualPrizeCandidate)throw Error("Primero verificá una billetera beneficiaria.");
  const owner=await (new ethers.Contract(addr("seasonManager"),["function owner() view returns(address)"],provider)).owner();
  if(!adminExecutionReady||!wallet||wallet.toLowerCase()!==owner.toLowerCase())throw Error("Para ejecutar el pago debés conectar la billetera propietaria del contrato.");
  if(manualPrizeCandidate.seasonId!==seasonId)throw Error("La temporada cambió. Volvé a verificar el premio.");
  const recipient=manualPrizeCandidate.recipient;
  const [finalized,amount,claimed]=await Promise.all([
   vault.seasonFinalized(seasonId),vault.prizeAmount(seasonId,recipient),vault.prizeClaimed(seasonId,recipient)
  ]);
  if(!finalized||claimed||BigInt(amount)===0n||BigInt(amount)!==manualPrizeCandidate.amount)throw Error("El premio cambió o ya fue reclamado. Volvé a verificar antes de continuar.");
  if(!window.confirm("Confirmá la entrega manual de "+fmt(amount,18)+" WLD a "+recipient+". El contrato solo permite pagar el importe ya asignado y bloquea duplicados."))return;
  setDisabled("manualPrizePayBtn",true);
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(vault,"claimPrizeFor",[seasonId,recipient],provider);
  if(!(await vault.prizeClaimed(seasonId,recipient)))throw Object.assign(new Error("La transacción se confirmó, pero PrizeVault todavía no registra el premio como cobrado."),{code:"PRIZE_STATE_MISMATCH",transactionHash:result.transactionHash});
  log("Entrega manual de premio confirmada on-chain a "+recipient+" · "+result.transactionHash);
  manualPrizeCandidate=null;
  setText("manualPrizeStatus","Pago confirmado. El contrato registró la entrega y bloqueó un segundo cobro.");
  try{await refreshAll();await refreshSeasonWinnersReview();}catch(refreshError){log("El pago quedó confirmado; falló la actualización de pantalla: "+(refreshError.message||String(refreshError)));}
 }catch(e){
  setText("manualPrizeStatus",e.shortMessage||e.message||String(e));
  setDisabled("manualPrizePayBtn",true);
 }
}

function assertSafeAssetExecution(){
 if(!adminExecutionReady||!wallet||!adminOwnerAddress||wallet.toLowerCase()!==adminOwnerAddress.toLowerCase())throw Error("Esta operación requiere conectar la billetera propietaria del contrato.");
 if(!adminAssetController)throw Error("AdminAssetController no está configurado.");
}
async function registeredRecipient(raw){
 const value=(raw||"").trim();
 if(!ethers.isAddress(value))throw Error("Ingresá una dirección de billetera válida.");
 if(!playerRegistry)throw Error("PlayerRegistry no está configurado.");
 const recipient=ethers.getAddress(value);
 if(!(await playerRegistry.isRegistered(recipient)))throw Error("La billetera no está registrada. Su propietario debe registrarla desde la pestaña Mi colonia.");
 return recipient;
}
async function configureSeasonProgression(){
 try{
  assertSafeAssetExecution();
  if(!adminAssetController)throw Error("AdminAssetController no está configurado.");
  const address=( $("adminProgressionAddress")?.value||"").trim();
  if(!ethers.isAddress(address))throw Error("Ingresá la dirección válida del contrato LandProgression.");
  const candidate=new ethers.Contract(address,["function owner() view returns(address)","function seasonId() view returns(uint256)","function seasonManager() view returns(address)","function landNFT() view returns(address)","function adminController() view returns(address)"],readProvider||provider);
  const [owner,configuredSeason,candidateSeasonManager,candidateLand,candidateController,current]=await Promise.all([candidate.owner(),candidate.seasonId(),candidate.seasonManager(),candidate.landNFT(),candidate.adminController(),adminAssetController.progressionForSeason(seasonId)]);
  if(current!==zero)throw Error("Esta temporada ya tiene una progresión vinculada. No se puede reemplazar.");
  if(owner.toLowerCase()!==adminOwnerAddress.toLowerCase()||BigInt(configuredSeason)!==BigInt(seasonId)||candidateSeasonManager.toLowerCase()!==addr("seasonManager").toLowerCase()||candidateLand.toLowerCase()!==addr("landNFT").toLowerCase()||candidateController.toLowerCase()!==(await adminAssetController.getAddress()).toLowerCase())throw Error("El contrato debe pertenecer al administrador, corresponder a esta temporada y estar enlazado al NFT/controlador correctos.");
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(adminAssetController,"setSeasonProgression",[seasonId,address],provider);
  const linked=await adminAssetController.progressionForSeason(seasonId);
  if(linked.toLowerCase()!==address.toLowerCase())throw Object.assign(new Error("La transacción se confirmó, pero la progresión vinculada no coincide."),{code:"PROGRESSION_LINK_MISMATCH",transactionHash:result.transactionHash});
  setText("adminGrantStatus","Progresión de temporada vinculada correctamente · "+result.transactionHash+". Ya podés conceder parcelas.");
  await runOneHealthCheck("adminAssets");
 }catch(e){setText("adminGrantStatus",e.shortMessage||e.message||String(e));}
}
async function previewLandGrant(){
 try{
  landGrantCandidate=null;setDisabled("grantLandBtn",true);
  const recipient=await registeredRecipient($("grantLandWallet")?.value);
  const landId=BigInt(($("grantLandId")?.value||"").trim());
  const level=Number($("grantLandLevel")?.value);
  const specialization=Number($("grantLandType")?.value);
  if(landId<1n||!Number.isInteger(level)||level<1||level>10||![0,1,2].includes(specialization))throw Error("Revisá el número de parcela, tipo y nivel (1 a 10).");
  if(!land||!adminAssetController)throw Error("NFT de parcelas o controlador administrativo no configurados.");
  const nftRead=new ethers.Contract(addr("landNFT"),["function exists(uint256) view returns(bool)","function MAX_LANDS() view returns(uint256)"],readProvider||provider);
  const [exists,max,controllerOwner,controllerProgression]=await Promise.all([
   nftRead.exists(landId),nftRead.MAX_LANDS(),adminAssetController.owner(),adminAssetController.progressionForSeason(seasonId)
  ]);
  if(landId>BigInt(max))throw Error("El número de parcela supera el límite del juego.");
  if(exists)throw Error("Esa parcela ya fue emitida. No se puede duplicar.");
  if(controllerOwner.toLowerCase()!==adminOwnerAddress.toLowerCase())throw Error("El controlador de concesiones no pertenece al administrador configurado.");
  if(controllerProgression===zero)throw Error("La progresión de esta temporada no está vinculada al controlador. Configurala primero.");
  const progressionRead=new ethers.Contract(controllerProgression,["function owner() view returns(address)","function seasonId() view returns(uint256)","function adminController() view returns(address)"],readProvider||provider);
  const [progressionOwner,progressionSeason,progressionController]=await Promise.all([progressionRead.owner(),progressionRead.seasonId(),progressionRead.adminController()]);
  if(progressionOwner.toLowerCase()!==adminOwnerAddress.toLowerCase()||BigInt(progressionSeason)!==BigInt(seasonId)||progressionController.toLowerCase()!==(await adminAssetController.getAddress()).toLowerCase())throw Error("La progresión vinculada no corresponde a esta temporada o al administrador configurado.");
  landGrantCandidate={recipient,landId,level,specialization,seasonId,progressionAddress:controllerProgression};
  const typeName=["Común","Minera","Defensiva"][specialization];
  setText("adminGrantStatus","Concesión verificada: parcela "+landId+" · "+typeName+" · nivel "+level+" · destinatario registrado "+recipient+".");
  setDisabled("grantLandBtn",!(adminExecutionReady&&wallet.toLowerCase()===adminOwnerAddress.toLowerCase()));
 }catch(e){landGrantCandidate=null;setDisabled("grantLandBtn",true);setText("adminGrantStatus",e.shortMessage||e.message||String(e));}
}
async function executeLandGrant(){
 try{
  assertSafeAssetExecution();
  if(!landGrantCandidate||landGrantCandidate.seasonId!==seasonId)throw Error("Primero verificá la concesión para la temporada seleccionada.");
  const {recipient,landId,level,specialization,progressionAddress}=landGrantCandidate;
  if(!(await playerRegistry.isRegistered(recipient)))throw Error("La billetera dejó de figurar como registrada.");
  const nftRead=new ethers.Contract(addr("landNFT"),["function exists(uint256) view returns(bool)"],readProvider||provider);
  if(await nftRead.exists(landId))throw Error("La parcela ya fue emitida. Actualizá la verificación.");
  if((await adminAssetController.progressionForSeason(seasonId)).toLowerCase()!==progressionAddress.toLowerCase())throw Error("La progresión de temporada cambió. Volvé a verificar la concesión.");
  if(!window.confirm("Confirmá la concesión de parcela "+landId+" a "+recipient+". Tipo: "+["común","minera","defensiva"][specialization]+". Nivel: "+level+". Esta operación es on-chain e irreversible."))return;
  setDisabled("grantLandBtn",true);
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(adminAssetController,"grantLand",[seasonId,recipient,landId,level,specialization],provider);
  const [ownerAfter,levelAfter,specializationAfter]=await Promise.all([land.ownerOf(landId),progression.levelOf(landId),progression.specializationOf(landId)]);
  if(ownerAfter.toLowerCase()!==recipient.toLowerCase()||Number(levelAfter)!==level||Number(specializationAfter)!==specialization)throw Object.assign(new Error("La transacción se confirmó, pero el NFT o su progresión no coinciden con la concesión solicitada."),{code:"LAND_GRANT_STATE_MISMATCH",transactionHash:result.transactionHash});
  landGrantCandidate=null;setText("adminGrantStatus","Parcela "+landId+" concedida y nivel/especialización verificados · "+result.transactionHash+".");
  log("Concesión administrativa confirmada: parcela "+landId+" a "+recipient+".");
  await runOneHealthCheck("adminAssets");
 }catch(e){setText("adminGrantStatus",e.shortMessage||e.message||String(e));setDisabled("grantLandBtn",true);}
}
async function previewAvatarGrant(){
 try{
  avatarGrantCandidate=null;setDisabled("grantAvatarsBtn",true);
  if(!adminAssetController||!avatarNFT)throw Error("NFT de avatares o controlador administrativo no configurados.");
  const recipient=await registeredRecipient($("grantAvatarWallet")?.value);
  const quantity=Number($("grantAvatarQuantity")?.value);
  if(!Number.isInteger(quantity)||quantity<1||quantity>100)throw Error("La cantidad de avatares debe ser de 1 a 100 por operación.");
  const grantSeason=await manager.seasons(seasonId);
  const latestBlock=await provider.getBlock("latest");
  if(grantSeason.token===zero||latestBlock.timestamp>=Number(grantSeason.endTime))throw Error("La temporada seleccionada ya cerró o no existe.");
  avatarGrantCandidate={recipient,quantity,seasonId};
  setText("adminAvatarStatus","Concesión verificada: "+quantity+" avatares para la billetera registrada "+recipient+".");
  setDisabled("grantAvatarsBtn",!(adminExecutionReady&&wallet.toLowerCase()===adminOwnerAddress.toLowerCase()));
 }catch(e){avatarGrantCandidate=null;setDisabled("grantAvatarsBtn",true);setText("adminAvatarStatus",e.shortMessage||e.message||String(e));}
}
async function executeAvatarGrant(){
 try{
  assertSafeAssetExecution();
  if(!avatarGrantCandidate)throw Error("Primero verificá la concesión de avatares.");
  const {recipient,quantity,seasonId:grantSeasonId}=avatarGrantCandidate;
  if(grantSeasonId!==seasonId)throw Error("La temporada seleccionada cambió. Volvé a verificar la concesión.");
  if(!(await playerRegistry.isRegistered(recipient)))throw Error("La billetera dejó de figurar como registrada.");
  if(!window.confirm("Confirmá la concesión de "+quantity+" avatares a "+recipient+". Los NFT serán intransferibles."))return;
  setDisabled("grantAvatarsBtn",true);
  const before=BigInt(await avatarNFT.avatarCountOf(recipient));
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(adminAssetController,"grantAvatars",[grantSeasonId,recipient,quantity],provider);
  const after=BigInt(await avatarNFT.avatarCountOf(recipient));
  if(after!==before+BigInt(quantity))throw Object.assign(new Error("La transacción se confirmó, pero el total de avatares del destinatario no coincide con la concesión."),{code:"AVATAR_GRANT_STATE_MISMATCH",transactionHash:result.transactionHash});
  avatarGrantCandidate=null;setText("adminAvatarStatus",quantity+" avatares concedidos y verificados · "+result.transactionHash+".");
  log("Concesión administrativa de "+quantity+" avatares confirmada a "+recipient+".");
  await runOneHealthCheck("adminAssets");
 }catch(e){setText("adminAvatarStatus",e.shortMessage||e.message||String(e));setDisabled("grantAvatarsBtn",true);}
}


const PRIZE_AUDIT_ABI=[
 "function rootPublished(uint256) view returns(bool)","function seasonFinalized(uint256) view returns(bool)",
 "function merkleRoot(uint256) view returns(bytes32)","function snapshotBlock(uint256) view returns(uint256)",
  "function winnerCount(uint256) view returns(uint256)","function prizePool(uint256) view returns(uint256)",
 "function totalAllocated(uint256) view returns(uint256)","function auditCheckPassed(uint256,uint8) view returns(bool)",
 "function setAuditCheck(uint256,uint8,bool)","function finalizeSeason(uint256)","function cancelMerkleRoot(uint256)",
 "function verifyPrize(uint256,address,uint256,uint256,uint256,bytes32[]) view returns(bool)"
];
const PRIZE_AUDIT_SCHEDULE=[1500,1000,700,500,400,350,300,250,200,150,...Array(20).fill(100),...Array(20).fill(50),...Array(50).fill(33)];
function prizeAuditContract(){return new ethers.Contract(addr("prizeVault"),PRIZE_AUDIT_ABI,readProvider||provider)}
async function refreshPrizeAuditPanel(){
 try{
  const a=prizeAuditContract(),[published,finalized,flags]=await Promise.all([a.rootPublished(seasonId),a.seasonFinalized(seasonId),Promise.all([0,1,2].map(i=>a.auditCheckPassed(seasonId,i)))]);
  const ready=published;
  for(let i=0;i<3;i++){
   setText("prizeAuditCheck"+i+"Status",flags[i]?"OK · registrado on-chain":finalized?"Cerrado":ready?"Pendiente":"Esperando publicación de la raíz");
   setDisabled("prizeAuditCheck"+i+"Btn",!adminExecutionReady||!ready||finalized);
  }
  setText("prizeAuditSummary",finalized?"Claims habilitados.":flags.every(Boolean)?"3/3 OK · listo para lanzar el claim.":flags.filter(Boolean).length+"/3 verificaciones OK.");
  setDisabled("cancelPrizeRootBtn",!adminExecutionReady||!published||finalized);
  setDisabled("launchPrizeClaimsBtn",!adminExecutionReady||!ready||finalized||!flags.every(Boolean));
 }catch(e){setText("prizeAuditSummary",e.shortMessage||e.message||String(e));setDisabled("launchPrizeClaimsBtn",true);setDisabled("cancelPrizeRootBtn",true);for(let i=0;i<3;i++)setDisabled("prizeAuditCheck"+i+"Btn",true)}
}
async function runPrizeAuditCheck(id){
 const labels=["ranking","billeteras y elegibilidad","cálculos"];
 try{
  if(!adminExecutionReady||!wallet)throw Error("Conectá la cuenta administrativa o un firmante autorizado del Safe verificado.");
  const a=prizeAuditContract(),[published,finalized]=await Promise.all([a.rootPublished(seasonId),a.seasonFinalized(seasonId)]);
  if(!published||finalized)throw Error("La raíz debe estar publicada y los claims todavía bloqueados.");
  setText("prizeAuditCheck"+id+"Status","Comprobando…");setDisabled("prizeAuditCheck"+id+"Btn",true);
  const s=await fetchExternalRanking(seasonId);
  if(s.mode!=="merkle-final"||!Array.isArray(s.entries))throw Error("El indexador no devolvió el snapshot Merkle final.");
  const [root,snapshotBlock,winners,pool,total]=await Promise.all([a.merkleRoot(seasonId),a.snapshotBlock(seasonId),a.winnerCount(seasonId),a.prizePool(seasonId),a.totalAllocated(seasonId)]);
  if(s.root.toLowerCase()!==root.toLowerCase()||BigInt(s.snapshotBlock)!==BigInt(snapshotBlock)||BigInt(s.entries.length)!==BigInt(winners))throw Error("Snapshot, raíz o cantidad de ganadores no coincide con la cadena.");
  if(id===0){
   if(s.entries.some((e,i)=>Number(e.rank)!==i+1))throw Error("Ranking con puestos faltantes o fuera de orden.");
   const rankingAbi=[
    "function productionFinalized() view returns(bool)",
    "function rankingScoreOf(address) view returns(uint256)",
    "function productionScoreOf(address) view returns(uint256)",
    "function theftScoreOf(address) view returns(uint256)",
    "function validTheftCountOf(address) view returns(uint256)",
    "function lastScoreAccruedAt(address) view returns(uint64)"
   ];
   const t=new ethers.Contract(s.token,rankingAbi,readProvider||provider);
   if(!(await t.productionFinalized()))throw Error("La producción no está finalizada.");
   const rows=[];
   for(let i=0;i<s.entries.length;i+=8){
    const batch=await Promise.all(s.entries.slice(i,i+8).map(async e=>{
     const account=ethers.getAddress(e.account);
     const [score,production,theft,count,last]=await Promise.all([
      t.rankingScoreOf(account,{blockTag:s.snapshotBlock}),
      t.productionScoreOf(account,{blockTag:s.snapshotBlock}),
      t.theftScoreOf(account,{blockTag:s.snapshotBlock}),
      t.validTheftCountOf(account,{blockTag:s.snapshotBlock}),
      t.lastScoreAccruedAt(account,{blockTag:s.snapshotBlock})
     ]);
     const scale=10n**12n;
     if(BigInt(e.score)!==BigInt(score)||
        BigInt(e.score6)!==BigInt(score)/scale||
        BigInt(e.productionScore6)!==BigInt(production)/scale||
        BigInt(e.theftScore6)!==BigInt(theft)/scale||
        BigInt(e.validTheftCount)!==BigInt(count)||
        BigInt(e.lastScoreAccruedAt)!==BigInt(last)){
      throw Error("Las métricas del ranking no coinciden con el estado on-chain: "+account);
     }
     return {account,score:BigInt(score)/scale,production:BigInt(production)/scale,
      theft:BigInt(theft)/scale,count:BigInt(count),last:BigInt(last)};
    }));
    rows.push(...batch);
   }
   const compare=(a,b)=>{
    if(a.score!==b.score)return a.score>b.score?-1:1;
    if(a.production!==b.production)return a.production>b.production?-1:1;
    if(a.theft!==b.theft)return a.theft>b.theft?-1:1;
    if(a.count!==b.count)return a.count>b.count?-1:1;
    if(a.last!==b.last)return a.last<b.last?-1:1;
    const aa=a.account.toLowerCase(),bb=b.account.toLowerCase();
    return aa<bb?-1:aa>bb?1:0;
   };
   for(let i=1;i<rows.length;i++){
    if(compare(rows[i-1],rows[i])>0)throw Error("El orden del ranking no respeta la puntuación y los desempates lexicográficos en la posición "+(i+1)+".");
   }
  }else if(id===1){
   const t=new ethers.Contract(s.token,["function rankingScoreOf(address) view returns(uint256)"],readProvider||provider);
   const managerRead=new ethers.Contract(addr("seasonManager"),["function seasonLandNFT(uint256) view returns(address)"],readProvider||provider);
   const landAddress=await managerRead.seasonLandNFT(seasonId),land=new ethers.Contract(landAddress,["function purchasedLandCountOf(address) view returns(uint256)"],readProvider||provider);
   const seen=new Set();
   for(let i=0;i<s.entries.length;i+=8)await Promise.all(s.entries.slice(i,i+8).map(async e=>{
    const account=ethers.getAddress(e.account),key=account.toLowerCase();
    if(seen.has(key))throw Error("Wallet duplicada: "+account);seen.add(key);
    const [count,score,valid]=await Promise.all([land.purchasedLandCountOf(account,{blockTag:s.snapshotBlock}),t.rankingScoreOf(account,{blockTag:s.snapshotBlock}),a.verifyPrize(seasonId,account,BigInt(e.score),BigInt(e.rank),BigInt(e.amount),e.proof)]);
    if(BigInt(count)===0n||BigInt(score)!==BigInt(e.score)||!valid)throw Error("Elegibilidad, score o prueba Merkle inválida: "+account);
   }));
  }else if(id===2){
   const prizePool=BigInt(pool),entries=s.entries;
   if(BigInt(s.prizePool)!==prizePool)throw Error("El snapshot no coincide con el pozo on-chain.");
   if(entries.length===0){if(BigInt(s.totalAllocated)!==0n||BigInt(total)!==0n)throw Error("Una temporada sin ganadores no puede declarar premios asignados.");}
   else if(BigInt(s.totalAllocated)!==prizePool||BigInt(total)!==prizePool)throw Error("La asignación total no coincide con el pozo.");
   const occupied=entries.length?PRIZE_AUDIT_SCHEDULE.slice(0,entries.length).reduce((sum,n)=>sum+BigInt(n),0n):1n;
   let used=0n;const expected=s.entries.map((e,i)=>{const amount=prizePool*BigInt(PRIZE_AUDIT_SCHEDULE[i])/occupied;used+=amount;return amount});
   let rest=entries.length?prizePool-used:0n;for(let i=0;rest>0n;i++,rest--)expected[i]+=1n;
   for(let i=0;i<s.entries.length;i++)if(Number(s.entries[i].rank)!==i+1||BigInt(s.entries[i].amount)!==expected[i])throw Error("Importe o puesto incorrecto en posición "+(i+1)+".");
   if(entries.length&&entries.reduce((sum,e)=>sum+BigInt(e.amount),0n)!==prizePool)throw Error("La suma de los premios no coincide con el pozo.");
  }else throw Error("Comprobación desconocida.");
  await submitAdminOperations([{to:addr("prizeVault"),abi:PRIZE_AUDIT_ABI,method:"setAuditCheck",args:[seasonId,id,true]}],"WORLD COLONIES · Auditoría "+labels[id],"Registrar OK la comprobación interna de "+labels[id]+" para temporada "+seasonId+".");
  if(adminSafeMode)setText("prizeAuditCheck"+id+"Status","Verificación superada · lote Safe pendiente de firmas.");
  else if(await a.auditCheckPassed(seasonId,id))setText("prizeAuditCheck"+id+"Status","OK · registrado on-chain");
  else throw Error("La comprobación pasó, pero no quedó registrada on-chain.");
  await refreshPrizeAuditPanel();
 }catch(e){
  setText("prizeAuditCheck"+id+"Status","FALLO · "+(e.shortMessage||e.message||String(e)));
  try{const a=prizeAuditContract();if(await a.auditCheckPassed(seasonId,id))await submitAdminOperations([{to:addr("prizeVault"),abi:PRIZE_AUDIT_ABI,method:"setAuditCheck",args:[seasonId,id,false]}],"WORLD COLONIES · Invalidar auditoría","Invalidar la comprobación fallida "+labels[id]+" de temporada "+seasonId+".")}catch(reset){setText("prizeAuditSummary","Error de comprobación y de invalidación: "+(reset.message||String(reset)))}
  await refreshPrizeAuditPanel();
 }finally{await refreshPrizeAuditPanel()}
}
async function cancelPrizeRoot(){
 try{
  if(!adminExecutionReady||!wallet)throw Error("Solo la cuenta propietaria o un firmante autorizado del Safe verificado puede cancelar la raíz.");
  const a=prizeAuditContract();
  if(!(await a.rootPublished(seasonId))||await a.seasonFinalized(seasonId))throw Error("No hay una raíz revisable que se pueda cancelar.");
  if(!window.confirm("La cancelación elimina la raíz Merkle y reinicia las tres verificaciones. Después habrá que corregir el problema y publicar una nueva raíz. ¿Continuar?"))return;
  await submitAdminOperations([{to:addr("prizeVault"),abi:PRIZE_AUDIT_ABI,method:"cancelMerkleRoot",args:[seasonId]}],"WORLD COLONIES · Cancelar raíz Merkle","Cancelar la raíz incorrecta de la temporada "+seasonId+" y reiniciar la auditoría interna.");
  if(adminSafeMode){setText("prizeAuditSummary","Lote Safe preparado; la raíz sigue publicada hasta que se ejecute.");return}
  if(await a.rootPublished(seasonId))throw Error("La transacción no canceló la raíz on-chain.");
  setText("prizeAuditSummary","Raíz cancelada y verificaciones reiniciadas. Corregí el indexador y volvé a publicar una raíz antes de repetir las tres comprobaciones.");
  await refreshPrizeAuditPanel();
 }catch(e){setText("prizeAuditSummary",e.shortMessage||e.message||String(e))}
}
async function launchPrizeClaims(){
 try{
  if(!adminExecutionReady||!wallet)throw Error("Solo la cuenta propietaria o un firmante autorizado del Safe verificado puede lanzar los claims.");
  const a=prizeAuditContract(),flags=await Promise.all([0,1,2].map(i=>a.auditCheckPassed(seasonId,i)));
  if(!flags.every(Boolean))throw Error("Se requieren las tres verificaciones internas en OK.");
  if(!window.confirm("Las tres verificaciones están OK. ¿Lanzar el claim de premios de la temporada "+seasonId+"?"))return;
  await submitAdminOperations([{to:addr("prizeVault"),abi:PRIZE_AUDIT_ABI,method:"finalizeSeason",args:[seasonId]}],"WORLD COLONIES · Lanzar claim","Habilitar claims después de la triple verificación interna de temporada "+seasonId+".");
  if(adminSafeMode){setText("prizeAuditSummary","Lote Safe preparado; el cobro sigue bloqueado hasta su ejecución.");return}
  if(!(await a.seasonFinalized(seasonId)))throw Error("La transacción no confirmó la habilitación de claims.");
  await refreshPrizeAuditPanel();await refreshSeasonWinnersReview();
 }catch(e){setText("prizeAuditSummary",e.shortMessage||e.message||String(e))}
}
async function refreshSeasonWinnersReview(){
 const container=$("seasonWinnersReview");if(!container)return;
 container.replaceChildren();
 try{
  if(!cfg.rankingApiUrl)throw Error("El ranking on-chain alternativo está deshabilitado para premios. Falta configurar el indexador Merkle externo.");
  {
   if(!cfg.rankingApiUrl)throw Error("El indexador externo no está configurado en web/config.js.");
   const snapshot=await fetchExternalRanking(seasonId);
   const rows=await Promise.all(snapshot.entries.slice(0,100).map(async entry=>({
    rank:entry.rank,account:entry.account,score:BigInt(entry.score),amount:entry.amount===undefined?null:BigInt(entry.amount),
    claimed:entry.amount===undefined?false:await vault.prizeClaimed(seasonId,entry.account)
   })));
   const table=document.createElement("table");table.className="adminWinnersTable";
   const head=document.createElement("thead"),headRow=document.createElement("tr");
   for(const label of ["Puesto","Billetera","Puntuación CLY","Premio WLD","Estado"]){const th=document.createElement("th");th.textContent=label;headRow.append(th);}
   head.append(headRow);table.append(head);
   const body=document.createElement("tbody");
   for(const item of rows){
    const tr=document.createElement("tr");
    const values=[String(item.rank),item.account.slice(0,8)+"…"+item.account.slice(-6),fmt(item.score,tokenDecimals)+" "+tokenSymbol,item.amount===null?"—":fmt(item.amount,18),item.claimed?"ENTREGADO":item.amount===null?"EN VIVO": "PENDIENTE DE COBRO"];
    for(const value of values){const td=document.createElement("td");td.textContent=value;tr.append(td);}
    body.append(tr);
   }
   table.append(body);container.append(table);
   const note=document.createElement("p");note.className="small muted";
   note.textContent="Fuente: indexador externo · "+(snapshot.mode==="merkle-final"?"raíz Merkle "+snapshot.root:"ranking en vivo")+" · bloque #"+snapshot.snapshotBlock+".";
   container.append(note);return;
  }
  if(!ranking||!vault){container.textContent="RankingEngine o PrizeVault no están configurados para esta temporada.";return;}
  const [rankFinalized,winnerCount,prizesFinalized]=await Promise.all([ranking.finalized(),ranking.winnerCount(),vault.seasonFinalized(seasonId)]);
  if(!rankFinalized){container.textContent="El ranking todavía no está finalizado. Continuá el cierre cuando termine la temporada.";return;}
  const count=Number(winnerCount),visible=Math.min(count,100);
  if(!visible){container.textContent="El ranking finalizó sin ganadores registrados.";return;}
  const rows=await Promise.all(Array.from({length:visible},async(_,index)=>{
   const winner=await ranking.winnerAt(index);
   const [amount,paid]=await Promise.all([vault.prizeAmount(seasonId,winner[0]),vault.prizeClaimed(seasonId,winner[0])]);
   return {rank:index+1,account:winner[0],score:winner[1],amount,claimed:paid};
  }));
  const table=document.createElement("table");table.className="adminWinnersTable";
  const head=document.createElement("thead"),headRow=document.createElement("tr");
  for(const label of ["Puesto","Billetera","Puntaje","Premio WLD","Estado"]){const th=document.createElement("th");th.textContent=label;headRow.append(th);}
  head.append(headRow);table.append(head);
  const body=document.createElement("tbody");
  for(const item of rows){
   const tr=document.createElement("tr");
   const values=[String(item.rank),item.account.slice(0,8)+"…"+item.account.slice(-6),fmt(item.score,tokenDecimals)+" "+tokenSymbol,item.amount>0n?fmt(item.amount,18):"Pendiente",item.claimed?"ENTREGADO":item.amount>0n?"PENDIENTE DE COBRO":"PENDIENTE DE ASIGNACIÓN"];
   for(const value of values){const td=document.createElement("td");td.textContent=value;tr.append(td);}
   body.append(tr);
  }
  table.append(body);container.append(table);
  const note=document.createElement("p");note.className="small muted";
  note.textContent="Ganadores registrados: "+count+". Se muestran los primeros "+visible+". "+(count>100?"Hay un empate que amplía el grupo de ganadores; para consultar un beneficiario no visible, usá la verificación individual de premio. ":"")+(prizesFinalized?"Asignación finalizada on-chain.":"La asignación de premios aún está en proceso.");
  container.append(note);
 }catch(e){container.textContent=e.shortMessage||e.message||String(e);}
}

async function refreshSeasonFinalizationStatus(){
 const button=$("continueSeasonFinalizationBtn");
 try{
  if(!cfg.rankingApiUrl)throw Error("El cierre on-chain alternativo está deshabilitado. Configurá el indexador externo y el flujo Merkle.");
  {
   if(!cfg.rankingApiUrl)throw Error("El indexador externo no está configurado en web/config.js.");
   if(!vault||!manager){setText("seasonFinalizationStatus","MerklePrizeVault o SeasonManager no configurados.");if(button)button.disabled=true;return;}
   const [seasonData,finalized,published,winners,snapshotBlock]=await Promise.all([manager.seasons(seasonId),vault.seasonFinalized(seasonId),vault.rootPublished(seasonId),vault.winnerCount(seasonId),vault.snapshotBlock(seasonId)]);
   const latest=await (readProvider||provider).getBlock("latest");
   const ended=Number(latest.timestamp)>=Number(seasonData.endTime);
   const tokenRead=new ethers.Contract(seasonData.token,["function productionFinalized() view returns(bool)"],readProvider||provider);
   const productionFinalized=await tokenRead.productionFinalized();
   const reviewComplete=published;
   setText("seasonFinalizationStatus",(ended?"Temporada terminada. ":"Temporada activa. ")+
    "Producción: "+(productionFinalized?"liquidada":"pendiente")+" · raíz Merkle: "+(published?"publicada":"pendiente")+
    " · snapshot #"+snapshotBlock+" · ganadores "+winners+" · auditoría interna "+(reviewComplete?"disponible":published?"pendiente":"no iniciada")+
    " · temporada "+(finalized?"finalizada":"pendiente")+".");
   if(button)button.disabled=true;
   return;
  }
  if(!vault||!manager){setText("seasonFinalizationStatus","PrizeVault o SeasonManager no configurados.");if(button)button.disabled=true;return;}
  const [seasonData,finalized,rankingAddress,progress]=await Promise.all([
   manager.seasons(seasonId),vault.seasonFinalized(seasonId),vault.rankingEngineOf(seasonId),vault.allocationProgress(seasonId)
  ]);
  const latestBlock=await (readProvider||provider).getBlock("latest");
  const ended=Number(latestBlock.timestamp)>=Number(seasonData.endTime);
  let rankingText="Ranking no configurado";
  if(rankingAddress!==zero){
   const rank=new ethers.Contract(rankingAddress,["function finalized() view returns(bool)","function finalizationStarted() view returns(bool)","function winnerCount() view returns(uint256)","function heapLength() view returns(uint256)"],readProvider||provider);
   const [rankFinalized,started,winners,remaining]=await Promise.all([rank.finalized(),rank.finalizationStarted(),rank.winnerCount(),rank.heapLength()]);
   rankingText="Ranking: "+(rankFinalized?"finalizado":"pendiente")+" · "+winners+" ganadores registrados · "+remaining+" entradas por procesar"+(started?" · cierre iniciado":"");
  }
  setText("seasonFinalizationStatus",(ended?"Temporada finalizada. ":"La temporada sigue abierta. ")+rankingText+". Reparto de premios: "+(finalized?"completado":"pendiente")+" · grupo "+progress.nextGroupStart+" · lectura "+progress.scanCursor+" · pagos "+progress.payoutCursor+".");
  if(button)button.disabled=!ended||finalized||rankingAddress===zero;
 }catch(e){
  setText("seasonFinalizationStatus",e.shortMessage||e.message||String(e));
  if(button)button.disabled=true;
 }
}
async function continueSeasonFinalization(){
 try{
  if(!cfg.rankingApiUrl)throw Error("El cierre on-chain alternativo está deshabilitado. Configurá el indexador externo y el flujo Merkle.");
  {
   if(!cfg.rankingApiUrl)throw Error("El indexador externo no está configurado en web/config.js.");
   if(!vault||!manager)throw Error("MerklePrizeVault o SeasonManager no configurados.");
   const [seasonData,finalized,published]=await Promise.all([manager.seasons(seasonId),vault.seasonFinalized(seasonId),vault.rootPublished(seasonId)]);
   const latest=await (readProvider||provider).getBlock("latest");
   if(Number(latest.timestamp)<Number(seasonData.endTime))throw Error("El cierre solo puede continuar después del final de la temporada.");
   if(!published)throw Error("Primero debe publicarse la raíz Merkle.");
   if(finalized)throw Error("La temporada ya está finalizada.");
   throw Error("La habilitación de claims se ejecuta exclusivamente desde Auditoría interna, después de registrar las tres comprobaciones OK.");
  }
  if(!vault||!manager)throw Error("PrizeVault o SeasonManager no configurados.");
  const [seasonData,finalized]=await Promise.all([manager.seasons(seasonId),vault.seasonFinalized(seasonId)]);
  const latestBlock=await (readProvider||provider).getBlock("latest");
  if(Number(latestBlock.timestamp)<Number(seasonData.endTime))throw Error("El cierre solo puede continuar después del final de la temporada.");
  if(finalized)throw Error("El reparto ya está finalizado.");
  if(!window.confirm("Se procesará un lote de hasta 100 pasos del ranking y/o reparto. Puede ser necesario repetir la operación en transacciones separadas. ¿Continuar?"))return;
  setDisabled("continueSeasonFinalizationBtn",true);
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(vault,"processSeasonFinalization",[seasonId,100],provider);
  setText("seasonFinalizationStatus","Lote confirmado on-chain · "+result.transactionHash+". Consultando el avance actualizado…");
  setText("seasonFinalizationStatus","Lote confirmado on-chain. Consultando el avance actualizado…");
  await refreshSeasonFinalizationStatus();
  await refreshSeasonWinnersReview();
  await runOneHealthCheck("prizes");
 }catch(e){
  setText("seasonFinalizationStatus",e.shortMessage||e.message||String(e));
  await refreshSeasonFinalizationStatus().catch(()=>setDisabled("continueSeasonFinalizationBtn",true));
 }
}

function invalidateLandGrantPreview(){
 landGrantCandidate=null;setDisabled("grantLandBtn",true);
 if($("adminGrantStatus"))setText("adminGrantStatus","Cambiaste los datos. Volvé a verificar la concesión antes de ejecutarla.");
}
function invalidateAvatarGrantPreview(){
 avatarGrantCandidate=null;setDisabled("grantAvatarsBtn",true);
 if($("adminAvatarStatus"))setText("Cambiaste los datos. Volvé a verificar la concesión antes de ejecutarla.");
}
function invalidateManualPrizePreview(){
 manualPrizeCandidate=null;setDisabled("manualPrizePayBtn",true);
 if($("manualPrizeStatus"))setText("Cambiaste la billetera. Volvé a verificar el premio antes de ejecutarlo.");
}
["grantLandWallet","grantLandId"].forEach(id=>$(id)?.addEventListener("input",invalidateLandGrantPreview));
["grantLandType","grantLandLevel"].forEach(id=>$(id)?.addEventListener("change",invalidateLandGrantPreview));
["grantAvatarWallet","grantAvatarQuantity"].forEach(id=>$(id)?.addEventListener("input",invalidateAvatarGrantPreview));
$("manualPrizeWallet")?.addEventListener("input",invalidateManualPrizePreview);

const ADMIN_OPERATION_MODULES=[
 {id:0,name:"Venta de parcelas",sale:"land"},{id:1,name:"Venta de avatares",sale:"avatar"},
 {id:2,name:"Producción"},{id:3,name:"Combate"},{id:4,name:"Mejoras"},{id:5,name:"Indexador externo de ranking"},
 {id:6,name:"Procesamiento de premios"},{id:7,name:"Cobro de premios"},{id:8,name:"Concesiones administrativas"},{id:9,name:"Consumibles de combate"}
];
const ADMIN_SALE_CONTROL_ABI=[
 "function saleStarted() view returns(bool)","function paused() view returns(bool)","function startSale()","function resumeSale()"
];
async function readAdminSaleStatus(configKey){
 try{
  const address=addr(configKey);
  if(!ethers.isAddress(address)||address.toLowerCase()===zero.toLowerCase())return {configured:false,paused:true};
  const isLand=configKey==="landSale";
  const abi=ADMIN_SALE_CONTROL_ABI;
  const sale=new ethers.Contract(address,abi,readProvider||provider);
  const paused=await sale.paused();
  const started=await sale.saleStarted();
  return {configured:true,started,paused};
 }catch(_){return {configured:false,started:false,paused:true};}
}
const ADMIN_OPERATIONS_ABI=[
 "function getModuleState(uint256,uint8) view returns(uint8)","function isModuleOperational(uint256,uint8) view returns(bool)",
 "function emergencyPaused() view returns(bool)","function activeLandSalesSeason() view returns(uint256)",
 "function activeAvatarSalesSeason() view returns(uint256)","function seasons(uint256) view returns(address,uint64,uint64)",
 "function openLandSales(uint256)","function setModuleState(uint256,uint8,uint8,bytes32)",
 "function setEmergencyPause(bool,bytes32)"
];
let adminOperationsSnapshot=null;
function adminOperationsContract(){
 if(!configured("seasonManager"))throw Error("SeasonManager no configurado.");
 return new ethers.Contract(addr("seasonManager"),ADMIN_OPERATIONS_ABI,readProvider||provider);
}
function renderAdminOperations(){
 const grid=$("adminOperationsGrid");if(!grid)return;grid.replaceChildren();
 if(!adminOperationsSnapshot){setText("adminOperationsStatus","Sin consulta de estados.");return;}
 const labels=["ACTIVO","PAUSADO","DESHABILITADO","COMPLETADO"];
 for(const item of ADMIN_OPERATION_MODULES){
  const r=adminOperationsSnapshot.modules[item.id],card=document.createElement("article");card.className="healthItem";
  const head=document.createElement("div");head.className="healthHead";
  const title=document.createElement("b");title.textContent=item.name;
  const badge=document.createElement("span");badge.className="healthState "+(adminOperationsSnapshot.emergencyPaused?"warn":r.operational?"ok":r.state===1?"warn":"");badge.textContent=adminOperationsSnapshot.emergencyPaused?"PAUSA GLOBAL":r.operational?"OPERATIVO":labels[r.state]||"DESCONOCIDO";
  head.append(title,badge);
  const detail=document.createElement("div");detail.className="healthDetail";detail.textContent=r.detail;
  const actions=document.createElement("div");actions.className="healthActions";
  const btn=document.createElement("button");btn.className="secondary";btn.disabled=!adminExecutionReady||r.state===3;
  if(item.sale){
   if(r.state===0){
    btn.textContent="Pausar venta";
    btn.addEventListener("click",()=>setAdminModuleState(item.id,1));
   }else{
    btn.textContent=r.state===1?"Reanudar venta":item.sale==="land"?"Abrir venta de parcelas":"Activar módulo de venta automática";
    btn.disabled=btn.disabled||!r.canOpen;
    btn.addEventListener("click",()=>item.sale==="land"?openAdminSale(item.sale):setAdminModuleState(item.id,0));
   }
  }else{
   btn.textContent=r.state===0?"Pausar módulo":r.state===2?"Activar módulo":r.state===3?"Completado":"Reanudar módulo";
   btn.addEventListener("click",()=>setAdminModuleState(item.id,r.state===0?1:0));
  }
  actions.append(btn);card.append(head,detail,actions);grid.append(card);
 }
 const global=$("adminEmergencyPauseBtn");
 if(global){global.textContent=adminOperationsSnapshot.emergencyPaused?"Quitar pausa global":"Activar pausa global";global.disabled=!adminExecutionReady;}
 setText("adminOperationsStatus","Temporada "+seasonId+" · pausa global "+(adminOperationsSnapshot.emergencyPaused?"ACTIVA":"inactiva")+
  " · parcelas "+(adminOperationsSnapshot.landSalesSeason||"sin abrir")+" · avatares "+(adminOperationsSnapshot.avatarSalesSeason||"sin abrir")+
  " · consultado "+new Date(adminOperationsSnapshot.checkedAt).toLocaleString("es-AR")+
  (adminSafeMode?" · Safe 1/1: las acciones generan un lote para importar y firmar.":adminExecutionReady?" · ejecución directa del propietario habilitada.":" · solo lectura; conectá una cuenta autorizada para operar."));
}
async function refreshAdminOperations(){
 if(!wallet||!provider||!configured("seasonManager")||!seasonId)return false;
 const m=adminOperationsContract();
 const [paused,landSale,avatarSale,seasonInfo,states,ops,landLocal,avatarLocal]=await Promise.all([
  m.emergencyPaused(),m.activeLandSalesSeason(),m.activeAvatarSalesSeason(),m.seasons(seasonId),
  Promise.all(ADMIN_OPERATION_MODULES.map(x=>m.getModuleState(seasonId,x.id))),
  Promise.all(ADMIN_OPERATION_MODULES.map(x=>m.isModuleOperational(seasonId,x.id))),
  readAdminSaleStatus("landSale"),readAdminSaleStatus("combatAvatarSale")
 ]);
 const now=Math.floor(Date.now()/1000),start=Number(seasonInfo[1]),end=Number(seasonInfo[2]);
 adminOperationsSnapshot={emergencyPaused:paused,landSalesSeason:Number(landSale),avatarSalesSeason:Number(avatarSale),checkedAt:Date.now(),
  modules:ADMIN_OPERATION_MODULES.map(x=>{
   const state=Number(states[x.id]);let detail=state===0?"Habilitado.":state===1?"Pausado; el estado y el trabajo pendiente se conservan.":state===2?"Deshabilitado.":"Completado.";
   let canOpen=true;
   let operational=ops[x.id];
   if(x.sale==="land"){
    const stop=end;canOpen=now<end&&state!==3;
    detail+=" Venta de parcelas "+(now<start?"programada":now<end?"abierta hasta el cierre":"cerrada")+".";
    if(!landLocal.configured){operational=false;detail+=" Contrato de venta local sin comprobar.";}
    else{operational=operational&&landLocal.started&&!landLocal.paused;detail+=" Contrato local: "+(!landLocal.started?"sin iniciar":landLocal.paused?"pausado":"iniciado y activo")+".";}
   }else if(x.sale==="avatar"){
    const phaseTwoStart=start+Math.floor((end-start)/3);canOpen=now<end&&state!==3;
    detail+=" Venta de avatares automática desde fase 2 ("+formatSeasonTimestamp(phaseTwoStart)+"). "+(now<phaseTwoStart?"Apertura programada":now<end?"ventana de venta abierta":"temporada cerrada")+".";
    if(!avatarLocal.configured){operational=false;detail+=" Contrato de venta local sin comprobar.";}
    else{const windowExpected=now>=start+Math.floor((end-start)/3)&&now<end&&state===0;operational=operational&&(!windowExpected||avatarLocal.started)&&!avatarLocal.paused;detail+=" Contrato local: "+(avatarLocal.paused?"pausado":avatarLocal.started?"ventana automática abierta":"configurado; apertura según fase 2")+".";}
   }
   return {state,operational,detail,canOpen};
  })};
 renderAdminOperations();return true;
}
function serializeAdminSafeBatch(value){
 if(Array.isArray(value))return "["+value.map(serializeAdminSafeBatch).join(",")+"]";
 if(typeof value==="object"&&value!==null){
  const keys=Object.keys(value).sort();
  let out="{"+JSON.stringify(keys,(_key,item)=>item===undefined?null:item);
  for(const key of keys)out+=serializeAdminSafeBatch(value[key])+",";
  return out+"}";
 }
 return JSON.stringify(value,(_key,item)=>item===undefined?null:item);
}
function createAdminSafeTransaction(descriptor){
 const iface=new ethers.Interface(descriptor.abi);
 const fragment=iface.getFunction(descriptor.method);
 if(!fragment||fragment.inputs.length!==descriptor.args.length)throw Error("No se pudo codificar "+descriptor.method+".");
 const inputs=fragment.inputs.map((input,index)=>({internalType:input.type,name:input.name||"arg"+index,type:input.type}));
 const values={};
 inputs.forEach((input,index)=>{const value=descriptor.args[index];values[input.name]=Array.isArray(value)?JSON.stringify(value.map(x=>typeof x==="bigint"?x.toString():x)):String(value);});
 return {to:descriptor.to,value:"0",data:null,contractMethod:{inputs,name:fragment.name,payable:fragment.stateMutability==="payable"},contractInputsValues:values};
}
function createAdminSafeBatch(descriptors,name,description,chainId){
 const batch={version:"1.0",chainId:String(chainId),createdAt:Date.now(),
  meta:{name,description,createdFromSafeAddress:adminOwnerAddress,createdFromOwnerAddress:wallet},
  transactions:descriptors.map(createAdminSafeTransaction)};
 const normalized={...batch,meta:{...batch.meta,name:null}};
 batch.meta.checksum=ethers.keccak256(ethers.toUtf8Bytes(serializeAdminSafeBatch(normalized)));
 return batch;
}
function downloadAdminSafeBatch(){
 const field=$("safeAdminBatchJson");if(!field?.value)return;
 const blob=new Blob([field.value],{type:"application/json"});
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download="world-colonies-admin-safe-batch.json";
 document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
}
async function submitAdminOperations(descriptors,name,description){
 if(!adminExecutionReady||!wallet||!provider)throw Error("Conectá una billetera autorizada.");
 if(!Array.isArray(descriptors)||!descriptors.length)throw Error("No hay operaciones administrativas para enviar.");
 if(adminOperationInFlight)throw Error("Ya hay una operación administrativa en curso.");
 if(adminSafeMode){
  const network=await provider.getNetwork();
  const batch=createAdminSafeBatch(descriptors,name,description,network.chainId);
  const field=$("safeAdminBatchJson"),panel=$("safeAdminBatchPanel");
  if(!field||!panel)throw Error("No está disponible el panel de exportación Safe.");
  field.value=JSON.stringify(batch,null,2);panel.hidden=false;
  setText("adminOperationsStatus","Lote Safe 1/1 preparado. Descargalo e importalo en Safe Transaction Builder; la operación no se ejecutó y requiere la firma de la EOA propietaria.");
  log("Lote administrativo preparado para Safe Transaction Builder 1/1; pendiente de firma y ejecución.");
  return {safeBatch:true};
 }
 adminOperationInFlight=true;
 try{
  const transactions=descriptors.map(item=>{
   if(!ethers.isAddress(item.to)||item.to.toLowerCase()===zero.toLowerCase())throw Error("Destino administrativo inválido.");
   const iface=new ethers.Interface(item.abi);
   return {to:item.to,data:iface.encodeFunctionData(item.method,item.args||[]),value:"0x0"};
  });
  const result=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch(transactions,{provider,expectedSender:wallet});
  await refreshAdminOperations();
  return result;
 }finally{
  adminOperationInFlight=false;
 }
}
async function setAdminModuleState(id,state){
 try{
  if(!adminExecutionReady||!wallet||!provider)throw Error("Conectá una billetera autorizada.");
  const item=ADMIN_OPERATION_MODULES[id];
  if(!item||(item.sale&&state!==1))throw Error("Las ventas solo se pausan aquí y se reanudan mediante su apertura específica.");
  const action=state===1?"pausar":"reanudar";
  if(!window.confirm("¿Confirmás "+action+" "+item.name+" en la temporada "+seasonId+"?"))return;
  await submitAdminOperations([{to:addr("seasonManager"),abi:ADMIN_OPERATIONS_ABI,method:"setModuleState",args:[seasonId,id,state,ethers.id("Admin panel: "+action+" "+item.name)]}],
   "WORLD COLONIES · "+action+" "+item.name,"Cambio de estado del módulo "+item.name+" en temporada "+seasonId+".");
  if(!adminSafeMode){
   const actual=Number(await adminOperationsContract().getModuleState(seasonId,id));
   if(actual!==state)throw Error("La UserOperation se confirmó, pero el estado del módulo no coincide con lo solicitado.");
   log(item.name+" "+(state===1?"pausado":"reanudado")+" y verificado on-chain.");
  }
 }catch(e){setText("adminOperationsStatus",e.shortMessage||e.message||String(e));}
}
async function openAdminSale(kind){
 try{
  if(!adminExecutionReady||!wallet||!provider)throw Error("Conectá una billetera autorizada.");
  if(kind!=="land")throw Error("La venta de avatares se abre automáticamente en la fase 2; solo se pausa o reanuda desde el módulo.");
  const fn="openLandSales";
  if(!window.confirm("¿Confirmás la apertura administrativa de la venta de parcelas para la temporada "+seasonId+"?"))return;
  const saleAddress=kind==="land"?addr("landSale"):addr("combatAvatarSale");
  if(!ethers.isAddress(saleAddress)||saleAddress.toLowerCase()===zero.toLowerCase())throw Error("Contrato de venta no configurado.");
  const saleRead=new ethers.Contract(saleAddress,ADMIN_SALE_CONTROL_ABI,readProvider||provider);
  const descriptors=[];
  if(!(await saleRead.saleStarted()))descriptors.push({to:saleAddress,abi:ADMIN_SALE_CONTROL_ABI,method:"startSale",args:[]});
  if(await saleRead.paused())descriptors.push({to:saleAddress,abi:ADMIN_SALE_CONTROL_ABI,method:"resumeSale",args:[]});
  descriptors.push({to:addr("seasonManager"),abi:ADMIN_OPERATIONS_ABI,method:fn,args:[seasonId]});
  await submitAdminOperations(descriptors,"WORLD COLONIES · apertura venta "+kind,
   "Preparación local de la venta y apertura explícita on-chain de "+kind+" para temporada "+seasonId+".");
  if(!adminSafeMode){
   const managerRead=adminOperationsContract();
   const [activeSeason,saleState]=await Promise.all([managerRead.activeLandSalesSeason(),readAdminSaleStatus("landSale")]);
   if(Number(activeSeason)!==Number(seasonId)||!saleState.configured||saleState.paused)throw Error("La UserOperation se confirmó, pero la apertura de venta no quedó en el estado esperado.");
   log("Apertura de venta "+kind+" confirmada y verificada on-chain.");
  }
 }catch(e){setText("adminOperationsStatus",e.shortMessage||e.message||String(e));}
}
async function toggleAdminEmergencyPause(){
 try{
  if(!adminExecutionReady||!wallet||!provider)throw Error("Conectá una billetera autorizada.");
  const next=!adminOperationsSnapshot?.emergencyPaused;
  if(!window.confirm(next?"¿Activar la pausa global de emergencia?":"¿Quitar la pausa global? Los módulos individualmente pausados seguirán pausados."))return;
  await submitAdminOperations([{to:addr("seasonManager"),abi:ADMIN_OPERATIONS_ABI,method:"setEmergencyPause",args:[next,ethers.id("Admin panel: emergency pause "+next)]}],
   "WORLD COLONIES · "+(next?"pausa global":"reanudar pausa global"),"Cambio de pausa global de emergencia.");
  if(!adminSafeMode){
   const actual=await adminOperationsContract().emergencyPaused();
   if(actual!==next)throw Error("La UserOperation se confirmó, pero la pausa global no refleja el estado solicitado.");
   log("Pausa global "+(next?"activada":"desactivada")+" y verificada on-chain.");
  }
 }catch(e){setText("adminOperationsStatus",e.shortMessage||e.message||String(e));}
}
