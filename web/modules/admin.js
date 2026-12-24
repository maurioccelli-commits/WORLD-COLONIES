const ADMIN_HEALTH_MODULES=[
 {key:"rpc",label:"Conectividad RPC"},
 {key:"admin",label:"Seguridad administrativa"},
 {key:"season",label:"Temporadas"},
 {key:"parcels",label:"Parcelas y ventas"},
 {key:"avatars",label:"Avatares"},
 {key:"production",label:"Producción"},
 {key:"attacks",label:"Ataques y defensa"},
 {key:"ranking",label:"Ranking"},
 {key:"prizes",label:"Premios"}
];
const adminHealthRecords={};
let adminHealthRunning=false;
let adminOwnerAddress=null;
let adminSafeVerified=false;
let manualPrizeCandidate=null;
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
 const summary=WCAdminHealth.summarize(adminHealthRecords);
 const summaryEl=$("adminHealthSummary");if(summaryEl)summaryEl.textContent=summary;
 const checked=$("adminHealthCheckedAt");if(checked){
  const dates=Object.values(adminHealthRecords).map(x=>x.checkedAt).filter(Boolean);
  checked.textContent=dates.length?"Última ejecución: "+new Date(Math.max(...dates)).toLocaleString("es-AR"):"Todavía no se ejecutaron comprobaciones.";
 }
}
function hideAdminPanel(){
 adminSafeVerified=false;adminOwnerAddress=null;
 manualPrizeCandidate=null;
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
  adminSafeVerified=false;
  let accessMode="propietario directo (solo lectura)";
  let authorized=owner.toLowerCase()===wallet.toLowerCase();
  const code=await provider.getCode(owner);
  if(code!=="0x"){
   try{
    const safe=new ethers.Contract(owner,["function getOwners() view returns(address[])","function getThreshold() view returns(uint256)","function getModulesPaginated(address,uint256) view returns(address[],address)"],provider);
    const [owners,threshold,modules]=await Promise.all([safe.getOwners(),safe.getThreshold(),safe.getModulesPaginated("0x0000000000000000000000000000000000000001",10)]);
    const uniqueOwners=new Set(owners.map(account=>account.toLowerCase())).size===3;
    adminSafeVerified=owners.length===3&&uniqueOwners&&BigInt(threshold)===2n&&modules[0].length===0;
    authorized=adminSafeVerified&&(owner.toLowerCase()===wallet.toLowerCase()||owners.some(account=>account.toLowerCase()===wallet.toLowerCase()));
    if(authorized)accessMode="Safe 2-de-3 verificada"+(owner.toLowerCase()===wallet.toLowerCase()?" conectada":" · firmante autorizado");
   }catch(_){
    if(owner.toLowerCase()!==wallet.toLowerCase())authorized=false;
   }
  }
  if(!authorized)return false;
  $("adminTab")?.classList.remove("hidden");
  setText("adminAccessStatus","Acceso verificado: "+accessMode+". Para firmar operaciones, conectá la propia Safe.");
  renderAdminHealth();
  runAllHealthChecks().catch(e=>log("Diagnóstico administrativo: "+(e.message||String(e))));
  return true;
 }catch(e){log("No se pudo verificar el acceso administrativo: "+(e.shortMessage||e.message||String(e)));return false;}
}
async function runHealthProbe(key){
 const timeout=async promise=>{
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("Tiempo de espera agotado (10 s).")),10000)})]);}
  finally{clearTimeout(timer);}
 };
 if(key==="rpc"){
  if(!readProvider&&!provider)return {configured:false,detail:"No hay proveedor RPC disponible."};
  const p=readProvider||provider;const [network,block]=await timeout(Promise.all([p.getNetwork(),p.getBlockNumber()]));
  if(Number(network.chainId)!==Number(cfg.chainId))throw Error("Red incorrecta: chain ID "+network.chainId+"; se esperaba "+cfg.chainId+".");
  return {ok:true,detail:"Red correcta (chain ID "+network.chainId+"). Bloque actual: "+block+"."};
 }
 if(key==="admin"){
  if(!configured("seasonManager"))return {configured:false,detail:"SeasonManager no está configurado."};
  const c=manager||adminHealthContract(addr("seasonManager"),["function owner() view returns(address)"]);
  const owner=await timeout(c.owner());
  const code=await timeout((readProvider||provider).getCode(owner));
  if(code==="0x")return {ok:true,degraded:true,detail:"El propietario de SeasonManager es una cuenta individual. No está configurada la protección multifirma 2-de-3."};
  const safe=new ethers.Contract(owner,[
   "function getOwners() view returns(address[])",
   "function getThreshold() view returns(uint256)",
   "function getModulesPaginated(address,uint256) view returns(address[],address)"
  ],readProvider||provider);
  const [owners,threshold,modules]=await timeout(Promise.all([
   safe.getOwners(),safe.getThreshold(),safe.getModulesPaginated("0x0000000000000000000000000000000000000001",10)
  ]));
  const unique=new Set(owners.map(x=>x.toLowerCase())).size===3;
  if(owners.length!==3||!unique||BigInt(threshold)!==2n||modules[0].length!==0)throw Error("La Safe debe tener 3 propietarios distintos, umbral 2 y ningún módulo habilitado.");
  return {ok:true,detail:"Safe compatible verificada: 3 propietarios, umbral 2-de-3 y sin módulos habilitados."};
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
  const [total,started,paused]=await timeout(Promise.all([n.totalMinted(),s.saleStarted(),s.paused()]));
  return {ok:true,degraded:!started||paused,detail:"NFT responde: "+total+" avatares emitidos. Venta: "+(started?(paused?"pausada":"activa"):"sin iniciar")+"."};
 }
 if(key==="production"){
  if(!production)return {configured:false,detail:"ProductionEngine no está configurado para esta temporada."};
  const [rate,id]=await timeout(Promise.all([production.tokensPerLandPerHour(),production.seasonId()]));
  if(BigInt(rate)===0n)throw Error("La tasa de producción configurada es cero.");
  return {ok:true,detail:"ProductionEngine responde. Temporada "+id+"; tasa por parcela/hora: "+fmt(rate,tokenDecimals)+" "+tokenSymbol+"."};
 }
 if(key==="attacks"){
  if(!combat)return {configured:false,detail:"CombatEngine no está configurado para esta temporada."};
  const [windowSize,limit,next]=await timeout(Promise.all([combat.ATTACK_WINDOW(),combat.MAX_ATTACKS_PER_WINDOW(),combat.nextAttackId()]));
  if(BigInt(windowSize)===0n||BigInt(limit)===0n)throw Error("Parámetros de combate inválidos.");
  return {ok:true,detail:"CombatEngine responde. Ventana: "+windowSize+" s; límite por ventana: "+limit+"; próximo ID: "+next+"."};
 }
 if(key==="ranking"){
  if(!ranking)return {configured:false,detail:"RankingEngine no está configurado para esta temporada."};
  const [finalized,started,top]=await timeout(Promise.all([ranking.finalized(),ranking.finalizationStarted(),ranking.topEntries(1)]));
  return {ok:true,degraded:started&&!finalized,detail:"RankingEngine responde. Finalizado: "+(finalized?"sí":"no")+"; cierre iniciado: "+(started?"sí":"no")+"; entradas consultables: "+top.accounts.length+"."};
 }
 if(key==="prizes"){
  if(!vault)return {configured:false,detail:"PrizeVault no está configurado."};
  const [pool,finalized,schedule]=await timeout(Promise.all([vault.prizePool(seasonId),vault.seasonFinalized(seasonId),vault.prizeScheduleLength(seasonId)]));
  return {ok:true,detail:"PrizeVault responde. Pozo: "+fmt(pool,18)+" WLD; reparto finalizado: "+(finalized?"sí":"no")+"; posiciones configuradas: "+schedule+"."};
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
  const canExecute=adminSafeVerified&&adminOwnerAddress&&wallet&&wallet.toLowerCase()===adminOwnerAddress.toLowerCase();
  setText("manualPrizeStatus","Premio verificado: "+fmt(amount,18)+" WLD. "+(canExecute?"La Safe está conectada y puede proponer/confirmar la operación.":"Solo lectura: conectá la propia Safe para ejecutar el pago."));
  setDisabled("manualPrizePayBtn",!canExecute);
 }catch(e){
  manualPrizeCandidate=null;setDisabled("manualPrizePayBtn",true);
  setText("manualPrizeStatus",e.shortMessage||e.message||String(e));
 }
}
async function manualPayPrize(){
 try{
  if(!manualPrizeCandidate)throw Error("Primero verificá una billetera beneficiaria.");
  const owner=await (new ethers.Contract(addr("seasonManager"),["function owner() view returns(address)"],provider)).owner();
  if(!adminSafeVerified||!wallet||wallet.toLowerCase()!==owner.toLowerCase())throw Error("Para ejecutar el pago debés conectar la propia Safe 2-de-3 verificada, no una cuenta firmante individual.");
  if(manualPrizeCandidate.seasonId!==seasonId)throw Error("La temporada cambió. Volvé a verificar el premio.");
  const recipient=manualPrizeCandidate.recipient;
  const [finalized,amount,claimed]=await Promise.all([
   vault.seasonFinalized(seasonId),vault.prizeAmount(seasonId,recipient),vault.prizeClaimed(seasonId,recipient)
  ]);
  if(!finalized||claimed||BigInt(amount)===0n||BigInt(amount)!==manualPrizeCandidate.amount)throw Error("El premio cambió o ya fue reclamado. Volvé a verificar antes de continuar.");
  if(!window.confirm("Confirmá la entrega manual de "+fmt(amount,18)+" WLD a "+recipient+". El contrato solo permite pagar el importe ya asignado y bloquea duplicados."))return;
  setDisabled("manualPrizePayBtn",true);
  const tx=await vault.claimPrizeFor(seasonId,recipient);
  await tx.wait();
  log("Entrega manual de premio confirmada on-chain a "+recipient+".");
  manualPrizeCandidate=null;
  setText("manualPrizeStatus","Pago confirmado. El contrato registró la entrega y bloqueó un segundo cobro.");
  try{await refreshAll();}catch(refreshError){log("El pago quedó confirmado; falló la actualización de pantalla: "+(refreshError.message||String(refreshError)));}
 }catch(e){
  setText("manualPrizeStatus",e.shortMessage||e.message||String(e));
  setDisabled("manualPrizePayBtn",true);
 }
}
