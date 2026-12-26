const selectedLandBatch=new Set();
const LAND_BATCH_MAX_PER_OPERATION=25;
function splitLandBatch(ids,maxSize=LAND_BATCH_MAX_PER_OPERATION){
 if(!Array.isArray(ids)||!Number.isInteger(maxSize)||maxSize<1)throw new Error("Tamaño de lote inválido.");
 const chunks=[];
 for(let i=0;i<ids.length;i+=maxSize)chunks.push(ids.slice(i,i+maxSize));
 return chunks;
}
async function loadOwnedLands(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProvider=provider,currentLand=land;
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const deploymentBlock=Number(cfg.deploymentBlock||0);
 if(!deploymentBlock)throw Error("Falta deploymentBlock en config.js para indexar tus parcelas.");
 const latest=await currentProvider.getBlockNumber();
 if(!isCurrent())return [];
 if(landEventIndexDeploymentBlock!==deploymentBlock||latest<landEventIndexBlock){
  landEventOwners=new Map();globeOccupiedIds=new Set();
  landEventIndexBlock=deploymentBlock-1;landEventIndexDeploymentBlock=deploymentBlock;
 }
 const filter=currentLand.filters.LandMinted(),chunk=50000;
 for(let from=landEventIndexBlock+1;from<=latest;from+=chunk){
  const to=Math.min(latest,from+chunk-1);
  const logs=await currentLand.queryFilter(filter,from,to);
  if(!isCurrent())return [];
  for(const entry of logs){
   const id=Number(entry.args.landId),owner=entry.args.owner.toLowerCase();
   globeOccupiedIds.add(id);landEventOwners.set(id,owner);
  }
  landEventIndexBlock=to;
 }
 return [...landEventOwners.entries()].filter(([,owner])=>owner===requestedWallet.toLowerCase()).map(([id])=>id).sort((a,b)=>a-b);
}

async function refreshSeasonAndBalances(signal,sessionEpoch,requestedWallet){
 const current=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const currentProvider=provider,currentManager=manager,currentWld=wld,currentToken=token,currentVault=vault;
 const [block,seasonInfo,seasonState,wb,tb,eb,prizePool]=await Promise.all([
  currentProvider.getBlock("latest"),currentManager.seasons(seasonId),currentManager.seasonState(seasonId),
  currentWld.balanceOf(requestedWallet),currentToken.balanceOf(requestedWallet),currentToken.eligibleBalanceOf(requestedWallet),
  currentVault?currentVault.prizePool(seasonId):0n
 ]);
 if(!current())return;
 season=seasonInfo;
 const now=Number(block.timestamp),start=Number(seasonInfo.startTime),end=Number(seasonInfo.endTime);
 setText("seasonClock",timeString(Math.max(0,now<start?start-now:end-now)));
 setText("seasonStatus",["Inexistente","Programada","Activa","Finalizada"][Number(seasonState)]||"—");
 setText("wldBalance",fmt(wb,18));setText("tokenBalance",fmt(tb,tokenDecimals));setText("eligibleBalance",fmt(eb,tokenDecimals));
 setText("prizePool",fmt(prizePool,18));setText("blockStatus","Bloque #"+block.number);
}

async function refreshLandSummary(signal,sessionEpoch,requestedWallet){
 const current=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const currentLand=land,currentSale=sale;
 const [landTotal,landMax,landCount,price,saleStarted,isPaused]=await Promise.all([
  currentLand.totalMinted(),currentLand.MAX_LANDS(),currentLand.landCountOf(requestedWallet),
  currentSale.landPrice(),currentSale.saleStarted(),currentSale.paused()
 ]);
 if(!current())return;
 setText("landPrice",fmt(price,18)+" WLD");
 setText("landSupply",Number(landTotal).toLocaleString("es-AR")+" / "+Number(landMax).toLocaleString("es-AR"));
 globeState.totalMinted=Number(landTotal);globeState.maxLands=Number(landMax);
 setText("globeCount",Number(landTotal).toLocaleString("es-AR")+" ocupadas · 18.000 parcelas");
 setText("ownedCount",Number(landCount)+" parcelas");
 saleAvailable=!!saleStarted&&!isPaused&&Number(landTotal)<Number(landMax);
 setDisabled("buyBtn",!saleAvailable||window.WC_WORLD_APP_BATCH_READY!==true);
 const marketUrl=cfg.seasonTokenPoolUrls?.[String(seasonId)]||cfg.seasonTokenPoolUrl||"";
 if(marketUrl){$("marketLink").href=marketUrl;$("marketLink").classList.remove("hidden");notice("marketNotice","Pool de la temporada configurado.","good")}
 else{$("marketLink").classList.add("hidden");notice("marketNotice","Mercado de temporada: pool Uniswap pendiente de creación.")}
 if(!saleStarted)notice("saleNotice","La venta todavía no fue activada por el administrador.");
 else if(isPaused)notice("saleNotice","La venta está pausada temporalmente.");
 else if(window.WC_WORLD_APP_BATCH_READY!==true)notice("saleNotice","La venta está activa en el contrato, pero la compra está deshabilitada hasta validar la aprobación y compra atómicas de World App.");
 else notice("saleNotice","Venta activa. El pago se realiza en WLD y la parcela se acuña soulbound.","good");
 drawGlobe();updateTargetBuyButton();
}

async function refreshProductionSummary(signal,sessionEpoch,requestedWallet){
 const current=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const currentProduction=production;
 if(!currentProduction){if(current())setText("productionRate","—");return}
 const rate=await currentProduction.tokensPerLandPerHour();
 if(!current())return;
 setText("productionRate",fmt(rate,tokenDecimals)+" / h");
}

async function refreshPlayerParcels(signal,sessionEpoch,requestedWallet){
 const current=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const ids=await loadOwnedLands(signal);
 if(!current())return;
 ownedIds=ids;
 drawGlobe();updateTargetBuyButton();
 await renderLands(signal);
 if(!current())return;
 setDisabled("claimAllBtn",!production||ownedIds.length===0||productionClaimInFlight);
}

async function refreshAll(){
 if(!wallet||!manager)return {complete:false,skipped:true};
 if(refreshAllInFlight||landPurchaseInFlight||avatarPurchaseInFlight){
  refreshAllPending=true;
  return refreshAllPromise||{complete:false,queued:true};
 }
 refreshAllPending=false;
 refreshAllInFlight=true;
 setText("refreshStatus","Actualizando secciones…");
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 refreshAllPromise=(async()=>{
  const first=await refreshCoordinator.runMany({
   "temporada y saldos":signal=>refreshSeasonAndBalances(signal,sessionEpoch,requestedWallet),
   "resumen de parcelas":signal=>refreshLandSummary(signal,sessionEpoch,requestedWallet),
   "producción":signal=>refreshProductionSummary(signal,sessionEpoch,requestedWallet),
   "autorización de parcelas":signal=>refreshLandApproval(signal),
   "avatares":signal=>refreshAvatarSale(signal)
  });
  if(!isCurrent())return {complete:false,stale:true,results:first.results};
  const second=await refreshCoordinator.runMany({
   "mis parcelas":signal=>refreshPlayerParcels(signal,sessionEpoch,requestedWallet),
   "ranking":signal=>refreshRanking(signal)
  });
  if(!isCurrent())return {complete:false,stale:true,results:[...first.results,...second.results]};
  const results=[...first.results,...second.results];
  const parcelsResult=second.results.find(item=>item.key==="mis parcelas");
  if(parcelsResult?.status==="fulfilled"){
   try{await refreshCoordinator.run("combate",signal=>refreshCombat(signal));results.push({key:"combate",status:"fulfilled"});}
   catch(reason){results.push({key:"combate",status:"rejected",reason});}
  }else{
   results.push({key:"combate",status:"rejected",reason:new Error("No se pudo actualizar el estado de parcelas; se conservó el panel de combate anterior.")});
  }
  const complete=results.every(item=>item.status==="fulfilled");
  const failed=results.filter(item=>item.status==="rejected");
  if(isCurrent()){
   const time=new Date().toLocaleTimeString("es-AR");
   setText("refreshStatus",complete?"Actualizado · "+time:"Actualización parcial · reintentaremos");
   const status=$("refreshStatus");
   if(status)status.title=failed.map(item=>item.key+": "+(item.reason?.message||"error")).join("\n");
   if(failed.length){
    for(const item of failed)log("No se pudo actualizar "+item.key+": "+(item.reason?.shortMessage||item.reason?.message||String(item.reason)));
   }
  }
  return {complete,results};
 })();
 try{return await refreshAllPromise;}
 catch(error){
  if(isCurrent()){setText("refreshStatus","Actualización parcial · reintentaremos");log("Error general de actualización: "+(error.message||String(error)));}
  return {complete:false,error};
 }finally{
  refreshAllInFlight=false;
  refreshAllPromise=null;
  if(refreshAllPending&&!landPurchaseInFlight&&!avatarPurchaseInFlight){
   refreshAllPending=false;
   queueMicrotask(()=>refreshAll().catch(e=>log("No se pudo reanudar la actualización: "+(e.message||String(e)))));
  }
 }
}

function parcelDefensePercent(defenseReserve,parcelCount,tokensForFullProtection,defenseCap){
 const count=BigInt(parcelCount),required=BigInt(tokensForFullProtection);
 if(count===0n||required===0n)return null;
 const perParcel=BigInt(defenseReserve)/count;
 const raw=perParcel*100n*10n**18n/required;
 const cap=BigInt(defenseCap);
 return raw>cap?cap:raw;
}

async function renderLands(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentLand=land,currentProduction=production,currentCombat=combat,currentProgression=progression;
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const host=$("landList");
 if(!ownedIds.length){if(isCurrent())host.innerHTML='<div class="empty">Todavía no tenés parcelas. Comprá la próxima parcela cuando la venta esté activa.</div>';return}
 const cards=[],displayIds=ownedIds.slice(0,60);
 let reservesDefenseForUi=0n;
 if(currentCombat&&currentProgression&&requestedWallet){
  const reserves=await currentCombat.combatReservesOf(requestedWallet);
  if(!isCurrent())return;
  reservesDefenseForUi=BigInt(reserves.defense);
 }
 for(let offset=0;offset<displayIds.length;offset+=20){
  const batch=displayIds.slice(offset,offset+20);
  const data=await Promise.all(batch.map(async id=>{
   const [minted,pending,required,cap]=await Promise.all([
    currentLand.mintedAt(id),
    currentProduction?currentProduction.pendingProduction(id):[0n,0n],
    currentProgression?currentProgression.defenseTokensForFullProtectionOf(id):0n,
    currentProgression?currentProgression.defenseCapOf(id):0n
   ]);
   let defensePercent=null;
   if(currentCombat&&currentProgression&&required>0n){
    defensePercent=parcelDefensePercent(BigInt(reservesDefenseForUi),ownedIds.length,required,cap);
   }
   return {id,minted,amount:pending[1]??pending.amount??0n,hours:pending[0]??pending.completeHours??0n,defensePercent};
  }));
  if(!isCurrent())return;
  for(const item of data){
   const defenseText=item.defensePercent===null?"—":fmt(item.defensePercent,18,2)+"%";
   cards.push('<article class="land"><div class="planet '+(item.id%3===0?"ice":item.id%3===1?"":"desert")+'"></div><b>Parcela #'+item.id+'</b><small>Adquirida · '+new Date(Number(item.minted)*1000).toLocaleDateString("es-AR")+'</small><small>Producción disponible</small><div class="amount">'+fmt(item.amount,tokenDecimals)+' '+tokenSymbol+'</div><small>Protección asignada</small><div class="amount">'+defenseText+'</div><small>'+item.hours.toString()+' horas listas para reclamar</small></article>');
  }
 }
 if(!isCurrent())return;
 host.innerHTML=cards.join("")+(ownedIds.length>60?'<div class="empty" style="grid-column:1/-1">Mostrando 60 de '+ownedIds.length+' parcelas. El reclamo procesa todas en lotes de hasta 50.</div>':"");
}

let landPurchaseInFlight=false,landUpgradeInFlight=false;
function txErrorMessage(e,action){
 const code=e?.code??e?.info?.error?.code;
 if(code===4001||code==="ACTION_REJECTED"||e?.action==="sendTransaction"&&e?.reason==="rejected")return action+" cancelada por el usuario en la billetera.";
 const receipt=e?.receipt||e?.info?.receipt;
 if(receipt&&Number(receipt.status)===0)return action+" revertida por el contrato. No se ejecutó la operación; la red sí cobró gas. Tx: "+(receipt.hash||e?.transactionHash||"consultá el explorador.");
 return e?.shortMessage||e?.info?.error?.message||e?.error?.message||e?.message||action+" no completada.";
}
async function refreshLandApproval(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentWld=wld,currentSale=sale;
 if(!requestedWallet||!currentWld||!currentSale||signal?.aborted)return;
 const allowance=await currentWld.allowance(requestedWallet,addr("landSale"));
 if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const price=await currentSale.landPrice();
 if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const panel=$("approvalPanel"),status=$("approvalStatus"),button=$("revokeApprovalBtn");
 if(!panel||!status||!button)return;
 panel.style.display=allowance>0n?"block":"none";
 if(allowance===0n){status.textContent="No hay autorización activa.";return}
 status.textContent="Autorizado: "+fmtExact(allowance,18)+" mWLD. "+(allowance>=price?"Alcanza para una parcela.":"No alcanza para el precio actual.");
 button.disabled=landPurchaseInFlight;
}


async function revokeLandApproval(){
 if(landPurchaseInFlight)return;
 const button=$("revokeApprovalBtn");if(button)button.disabled=true;
 try{
  const tx=await wld.approve(addr("landSale"),0n);
  log("Revocación enviada · "+tx.hash);
  const receipt=await tx.wait();
  if(Number(receipt.status)!==1)throw Object.assign(new Error("Revocación revertida"),{receipt});
  log("Autorización revocada. El contrato ya no puede usar ese allowance.");
  await refreshLandApproval();
 }catch(e){log(txErrorMessage(e,"Revocación"));await refreshLandApproval().catch(()=>{})}
 finally{if(button)button.disabled=false}
}
async function buyLand(landId){
 if(refreshAllInFlight)refreshAllPending=true;
 if(landPurchaseInFlight){log("Ya hay una compra de parcela en curso; esperá su confirmación.");return}
 if(!Number.isInteger(Number(landId))||Number(landId)<1||Number(landId)>globeState.maxLands){log("Seleccioná una parcela válida del globo.");notice("targetNotice","Seleccioná una parcela válida antes de comprar.");return}
 if(window.WC_WORLD_APP_BATCH_READY!==true){const message="Compra temporalmente deshabilitada: falta validar el lote atómico de World App (approve + buyLands). No se envió ninguna transacción.";log(message);notice("targetNotice",message);return}
 if(!sale||!wld||!wallet){log("Compra detenida: billetera o contratos no disponibles.");notice("targetNotice","Conectá World App para comprar.");return}
 landPurchaseInFlight=true;
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentSale=sale,currentWld=wld;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const buyButton=$("targetBuyBtn"),revokeButton=$("revokeApprovalBtn");
 if(buyButton)buyButton.disabled=true;if(revokeButton)revokeButton.disabled=true;
 let action="Compra",confirmed=false;
 try{
  const price=await currentSale.landPrice();
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  action="Compra atómica";
  log("Enviando aprobación exacta + buyLands(["+landId+"]) en una única UserOperation atómica de World App…");
  const batch=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([
   {to:currentWld.target,data:currentWld.interface.encodeFunctionData("approve",[addr("landSale"),price])},
   {to:currentSale.target,data:currentSale.interface.encodeFunctionData("buyLands",[[BigInt(landId)]])}
  ],{provider});
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió después de la confirmación."),{code:"STALE_SESSION"});
  const purchased=batch.receipt.logs.some(entry=>{try{const parsed=currentSale.interface.parseLog(entry);return entry.address.toLowerCase()===currentSale.target.toLowerCase()&&parsed?.name==="LandPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase()&&BigInt(parsed.args.landId)===BigInt(landId)}catch{return false}});
  if(!purchased)throw Object.assign(new Error("La transacción se confirmó, pero no se encontró el evento LandPurchased esperado. Se requiere reconciliación on-chain."),{code:"PURCHASE_EVENT_MISSING",transactionHash:batch.transactionHash});
  confirmed=true;
  log("Compra atómica confirmada: parcela #"+landId+" acuñada · "+batch.transactionHash);
 }catch(e){
  if(isCurrent())log(txErrorMessage(e,action));
 }finally{
  // El bloqueo solo cubre la firma y confirmación on-chain, nunca el refresco de pantalla.
  landPurchaseInFlight=false;
  if(buyButton)buyButton.disabled=false;
  if(revokeButton)revokeButton.disabled=false;
  if(isCurrent())updateTargetBuyButton();
 }
 const refreshNeeded=confirmed||refreshAllPending;
 refreshAllPending=false;
 if(refreshNeeded&&wallet&&manager){
  if(confirmed&&isCurrent())notice("targetNotice","Compra confirmada. Actualizando tus parcelas…","good");
  await refreshAll().catch(e=>log("No se pudo actualizar la pantalla después de la compra: "+(e.shortMessage||e.message||String(e))));
  if(confirmed&&isCurrent())await refreshLandApproval().catch(e=>log("No se pudo actualizar la autorización: "+(e.message||String(e))));
  if(isCurrent())updateTargetBuyButton();
 }
}

function updateTargetBuyButton(){
 const btn=$("targetBuyBtn");if(!btn)return;
 const id=Number(globeState.selected||0);
 const available=!!id&&id<=globeState.maxLands&&!globeOccupiedIds.has(id);
 const canBuy=available&&!!wallet&&!!sale&&saleAvailable&&window.WC_WORLD_APP_BATCH_READY===true;
 btn.disabled=!canBuy;
 btn.style.display=canBuy?"":"none";
 btn.title=canBuy?"Comprar la parcela #"+id:"La compra no está disponible para esta parcela.";
 updateLandBatchControls();
 const showDetails=!!id&&!available;
 $("targetHeader").style.display=showDetails?"":"none";
 $("targetParcelInfo").style.display=showDetails?"":"none";
 $("targetStats").style.display=showDetails?"":"none";
 $("targetNotice").style.display=showDetails?"":"none";
 $("targetAttackBtn").style.display="none";
}

async function buySelectedLand(){
 const id=Number(globeState.selected||0);
 if(!id){log("No se inició la compra: primero seleccioná una parcela libre en el mapa.");notice("targetNotice","Primero seleccioná una parcela libre en el mapa.");return;}
 if(id<1||id>globeState.maxLands){notice("targetNotice","Número de parcela inválido.");return;}
 if(globeOccupiedIds.has(id)){notice("targetNotice","Esta parcela ya está ocupada.");updateTargetBuyButton();return;}
 if(!saleAvailable){notice("targetNotice","La venta no está disponible en este momento.");return;}
 await buyLand(id);
}

function addSelectedLandToBatch(){
 const id=Number(globeState.selected||0);
 if(!id||id<1||id>globeState.maxLands||globeOccupiedIds.has(id)){notice("targetNotice","Elegí una parcela libre para agregarla al lote.");return}
 if(selectedLandBatch.has(id)){notice("targetNotice","La parcela #"+id+" ya está en el lote.");return}
 if(selectedLandBatch.size>=100){notice("targetNotice","El lote admite como máximo 100 parcelas.");return}
 selectedLandBatch.add(id);updateLandBatchControls();
 notice("targetNotice","Parcela #"+id+" agregada. Lote: "+selectedLandBatch.size+"/100.","good");
}
function removeSelectedLandFromBatch(id){selectedLandBatch.delete(Number(id));updateLandBatchControls()}
function clearLandBatch(){selectedLandBatch.clear();updateLandBatchControls()}
function updateLandBatchControls(){
 const count=selectedLandBatch.size,ids=[...selectedLandBatch].sort((a,b)=>a-b);
 const label=$("landBatchStatus"),buy=$("buyLandBatchBtn"),add=$("addLandToBatchBtn");
 if(label)label.textContent=count+" / 100 parcelas seleccionadas"+(count?" · #"+ids.join(", #"):"");
 if(add){const id=Number(globeState.selected||0);add.disabled=!id||id>globeState.maxLands||globeOccupiedIds.has(id)||count>=100||selectedLandBatch.has(id)}
 if(buy){buy.disabled=count<1||count>100||!wallet||!sale||!saleAvailable||window.WC_WORLD_APP_BATCH_READY!==true||landPurchaseInFlight;buy.textContent="Comprar lote ("+count+")"}
}
async function reconcilePendingLandPurchases(){
 const journal=window.WC_LAND_PURCHASE_JOURNAL;
 if(!journal||!wallet||!provider||!sale)return {resolved:0,pending:0};
 const rows=journal.unresolved(wallet,seasonId);let resolved=0,pending=0;
 for(const row of rows){
  if(!row.userOpHash){pending++;continue}
  try{
   const operation=await window.WC_WORLD_TRANSACTIONS.waitForUserOperation(row.userOpHash,{intervalMs:1000,timeoutMs:5000});
   const receipt=await window.WC_WORLD_TRANSACTIONS.waitForTransactionReceipt(operation.transactionHash,provider,{receiptTimeoutMs:5000});
   const events=new Map();let summary=null;
   for(const entry of receipt.logs){try{
    if(entry.address.toLowerCase()!==row.saleAddress.toLowerCase())continue;
    const parsed=sale.interface.parseLog(entry);
    if(parsed?.name==="LandPurchased"&&parsed.args.buyer.toLowerCase()===row.wallet)events.set(Number(parsed.args.landId),parsed.args);
    if(parsed?.name==="LandsPurchased"&&parsed.args.buyer.toLowerCase()===row.wallet)summary=parsed.args;
   }catch{}}
   const price=BigInt(row.price),total=price*BigInt(row.ids.length);
   const prize=price*7000n/10000n,development=price*2000n/10000n,creator=price-prize-development;
   const individual=row.ids.every(id=>{const event=events.get(Number(id));return event&&Number(event.prizeSeasonId)===Number(row.seasonId)&&BigInt(event.totalPaid)===price&&BigInt(event.prizeAmount)===prize&&BigInt(event.developmentAmount)===development&&BigInt(event.creatorAmount)===creator});
   const ordered=[...row.ids].sort((a,b)=>a-b);
   const valid=individual&&events.size===row.ids.length&&summary&&Number(summary.prizeSeasonId)===Number(row.seasonId)&&Number(summary.quantity)===row.ids.length&&BigInt(summary.totalPaid)===total&&Number(summary.firstLandId)===ordered[0]&&Number(summary.lastLandId)===ordered[ordered.length-1];
   if(valid){journal.update(row.id,{status:"confirmed",transactionHash:operation.transactionHash,reconciledAt:Date.now()});resolved++}
   else{journal.update(row.id,{status:"reconciliation_required",transactionHash:operation.transactionHash,lastErrorCode:"PURCHASE_EVENTS_MISMATCH"});pending++}
  }catch(error){
   if(["USER_OP_FAILED","TRANSACTION_REVERTED"].includes(error?.code)){journal.update(row.id,{status:"failed",lastErrorCode:String(error.code),lastError:String(error.message||error).slice(0,500)});resolved++}
   else{journal.update(row.id,{status:"pending",lastErrorCode:String(error?.code||"UNKNOWN"),lastError:String(error?.message||error).slice(0,500)});pending++}
  }
 }
 return {resolved,pending};
}

async function buySelectedLandBatch(){
 if(landPurchaseInFlight){notice("targetNotice","Ya hay una compra en curso.");return}
 const ids=[...selectedLandBatch].sort((a,b)=>a-b);
 const journal=window.WC_LAND_PURCHASE_JOURNAL;
 if(!journal){notice("targetNotice","Registro seguro no disponible. Compra bloqueada.");return}
 if(journal.unresolved(wallet,seasonId).length){\n  notice("targetNotice","Consultando el estado de la compra anterior; no se enviará una nueva operación…");\n  const result=await reconcilePendingLandPurchases();\n  const remaining=journal.unresolved(wallet,seasonId).length;\n  notice("targetNotice",remaining?"Sigue habiendo una operación sin resolver ("+remaining+"). No se enviará otra compra. Volvé a consultar más tarde.":"La operación anterior quedó conciliada. Revisá las parcelas y volvé a pulsar Comprar para iniciar otra operación.",""+(remaining?"warn":"good"));\n  if(result.resolved&&wallet&&manager)await refreshAll().catch(()=>{});\n  return;\n }
 if(ids.length<1||ids.length>100){notice("targetNotice","Seleccioná entre 1 y 100 parcelas.");return}
 if(ids.some(id=>!Number.isInteger(id)||id<1||id>globeState.maxLands||globeOccupiedIds.has(id))){notice("targetNotice","El lote contiene parcelas inválidas u ocupadas. Revisá la selección.");return}
 if(window.WC_WORLD_APP_BATCH_READY!==true){const message="Compra agrupada deshabilitada hasta validar lotes de hasta 25 parcelas y recuperación de operaciones pendientes en World App. No se envió ninguna transacción.";log(message);notice("targetNotice",message);return}
 if(!sale||!wld||!wallet||!saleAvailable){notice("targetNotice","Venta o billetera no disponibles.");return}
 landPurchaseInFlight=true;updateLandBatchControls();
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentSale=sale,currentWld=wld;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const buyButton=$("buyLandBatchBtn"),revokeButton=$("revokeApprovalBtn");
 if(buyButton)buyButton.disabled=true;if(revokeButton)revokeButton.disabled=true;
 let confirmedAny=false,stopped=false,currentJournalRow=null;
 try{
  const price=await currentSale.landPrice();
  const chunks=splitLandBatch(ids,LAND_BATCH_MAX_PER_OPERATION);
  for(let index=0;index<chunks.length;index++){
   const chunkIds=chunks[index],total=price*BigInt(chunkIds.length);
   currentJournalRow=journal.create({wallet:requestedWallet,seasonId,saleAddress:currentSale.target,ids:chunkIds,price:price.toString()});
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió antes del lote "+(index+1)+"."),{code:"STALE_SESSION"});
   log("Lote "+(index+1)+"/"+chunks.length+": solicitando aprobación de World App para "+chunkIds.length+" parcelas. Cada lote es una UserOperation atómica independiente.");
   const batch=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([
    {to:currentWld.target,data:currentWld.interface.encodeFunctionData("approve",[addr("landSale"),total])},
    {to:currentSale.target,data:currentSale.interface.encodeFunctionData("buyLands",[chunkIds.map(BigInt)])}
   ],{provider,onSubmitted:info=>journal.update(currentJournalRow.id,{status:"submitted",userOpHash:info.userOpHash,transactionHash:info.transactionHash||null,submittedAt:Date.now()})});
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió después de confirmar el lote "+(index+1)+"."),{code:"STALE_SESSION"});
   const purchased=new Map();let summary=null;
   const expectedPrize=price*7000n/10000n,expectedDevelopment=price*2000n/10000n,expectedCreator=price-expectedPrize-expectedDevelopment;
   for(const entry of batch.receipt.logs){try{
    if(entry.address.toLowerCase()!==currentSale.target.toLowerCase())continue;
    const parsed=currentSale.interface.parseLog(entry);
    if(parsed?.name==="LandPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase())purchased.set(Number(parsed.args.landId),parsed.args);
    if(parsed?.name==="LandsPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase())summary=parsed.args;
   }catch{}}
   const individualEventsValid=chunkIds.every(id=>{
    const event=purchased.get(id);
    return event&&Number(event.prizeSeasonId)===Number(seasonId)&&BigInt(event.totalPaid)===price&&BigInt(event.prizeAmount)===expectedPrize&&BigInt(event.developmentAmount)===expectedDevelopment&&BigInt(event.creatorAmount)===expectedCreator;
   });
   const idsOrdered=[...chunkIds].sort((a,b)=>a-b);
   if(!individualEventsValid||purchased.size!==chunkIds.length||!summary||Number(summary.prizeSeasonId)!==Number(seasonId)||Number(summary.quantity)!==chunkIds.length||BigInt(summary.totalPaid)!==total||Number(summary.firstLandId)!==idsOrdered[0]||Number(summary.lastLandId)!==idsOrdered[idsOrdered.length-1]){
    throw Object.assign(new Error("Receipt confirmado, pero los eventos del lote "+(index+1)+" no coinciden. Se detuvo la secuencia y se requiere reconciliación on-chain."),{code:"PURCHASE_BATCH_EVENTS_MISMATCH",transactionHash:batch.transactionHash});
   }
   journal.update(currentJournalRow.id,{status:"confirmed",userOpHash:batch.userOpHash,transactionHash:batch.transactionHash,confirmedAt:Date.now()});
   for(const id of chunkIds)selectedLandBatch.delete(id);
   confirmedAny=true;updateLandBatchControls();
   log("Lote "+(index+1)+"/"+chunks.length+" confirmado: "+chunkIds.length+" NFT entregados · "+batch.transactionHash);
  }
  if(confirmedAny&&selectedLandBatch.size===0){
   log("Compra agrupada completa: "+ids.length+" parcelas procesadas en "+chunks.length+" operaciones independientes.");
   notice("targetNotice","Compra agrupada completa: "+ids.length+" parcelas. Actualizando…","good");
  }else if(confirmedAny){
   notice("targetNotice","Secuencia detenida. Se conservaron "+selectedLandBatch.size+" parcelas sin confirmar; revisá el estado antes de continuar.");
  }
 }catch(e){
  stopped=true;
  if(currentJournalRow){
   const definitiveFailure=["USER_OP_FAILED","TRANSACTION_REVERTED"].includes(e?.code),rejected=e?.code===4001||e?.code==="ACTION_REJECTED";
   try{journal.update(currentJournalRow.id,{status:definitiveFailure||rejected?"failed":"unknown",userOpHash:e?.userOpHash||journal.get(currentJournalRow.id)?.userOpHash||null,transactionHash:e?.transactionHash||journal.get(currentJournalRow.id)?.transactionHash||null,lastErrorCode:String(e?.code||"UNKNOWN"),lastError:String(e?.message||e).slice(0,500)})}catch(storageError){log("No se pudo actualizar el journal; el registro previo permanece bloqueante: "+storageError.message)}
  }
  if(isCurrent()){
   log(txErrorMessage(e,"Compra agrupada"));
   if(confirmedAny)notice("targetNotice","La secuencia se detuvo después de "+(ids.length-selectedLandBatch.size)+" parcelas confirmadas. Las restantes siguen seleccionadas; no se enviaron más operaciones.");
  }
 }finally{
  landPurchaseInFlight=false;
  if(buyButton)buyButton.disabled=false;if(revokeButton)revokeButton.disabled=false;
  updateLandBatchControls();if(isCurrent())updateTargetBuyButton();
 }
 if((confirmedAny||refreshAllPending)&&wallet&&manager){
  refreshAllPending=false;
  await refreshAll().catch(e=>log("No se pudo actualizar después de los lotes: "+(e.shortMessage||e.message||String(e))));
  if(confirmedAny&&isCurrent())await refreshLandApproval().catch(e=>log("No se pudo actualizar autorización: "+e.message));
 }
}

function upgradeCostFor(level,specialization){
 const base=(10n<<BigInt(level-1))*10n**BigInt(tokenDecimals);
 return specialization===0?base:base*125n/100n;
}

async function upgradeSelectedLand(){
 if(landUpgradeInFlight)return;
 if(refreshAllInFlight)refreshAllPending=true;
 landUpgradeInFlight=true;setDisabled("upgradeLandBtn",true);
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProgression=progression,currentToken=token;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 let confirmed=false;
 try{
  if(!currentProgression||!globeState.selected)throw Error("La progresión de parcelas no está configurada.");
  const id=Number(globeState.selected);
  const level=Number(await currentProgression.levelOf(id));
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(level>=5)throw Error("La parcela ya alcanzó el nivel máximo.");
  const specialization=level===1?Number($("landSpecialization").value):Number(await currentProgression.specializationOf(id));
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(![0,1,2].includes(specialization))throw Error("La especialización seleccionada no es válida.");
  const cost=upgradeCostFor(level,specialization);
  if(await currentToken.freeBalanceOf(requestedWallet)<cost)throw Error("No tenés suficientes CLY libres para mejorar esta parcela.");
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  const tx=await currentProgression.upgradeLand(id,specialization);
  log("Mejora de parcela enviada · "+tx.hash);
  const receipt=await tx.wait();
  if(Number(receipt.status)!==1)throw Object.assign(new Error("La mejora fue revertida"),{receipt});
  confirmed=true;
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  log("Parcela #"+id+" mejorada al nivel "+(level+1)+".");
 }catch(e){if(isCurrent())log("Mejora de parcela: "+(e.shortMessage||e.message||String(e)));}
 finally{
  landUpgradeInFlight=false;
  if(isCurrent())setDisabled("upgradeLandBtn",!globeState.selected);
 }
 const refreshNeeded=confirmed||refreshAllPending;refreshAllPending=false;
 if(refreshNeeded&&wallet&&manager){
  await refreshAll().catch(e=>log("No se pudo actualizar después de la mejora: "+(e.message||String(e))));
  if(confirmed&&isCurrent()&&globeState.selected)await selectGlobeLand(Number(globeState.selected));
 }
}
