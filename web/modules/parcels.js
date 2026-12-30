function landPurchaseAmounts(price){
 const amount=BigInt(price),prize=amount*7250n/10000n,development=amount*1250n/10000n,liquidity=amount*500n/10000n;
 return {prize,development,liquidity,creator:amount-prize-development-liquidity};
}
const LAND_BATCH_MAX_PER_OPERATION=100;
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
 const [block,seasonInfo,seasonState,wb,tb,score,prizePool]=await Promise.all([
  currentProvider.getBlock("latest"),currentManager.seasons(seasonId),currentManager.seasonState(seasonId),
  currentWld.balanceOf(requestedWallet),currentToken.balanceOf(requestedWallet),currentToken.rankingScoreOf(requestedWallet),
  currentVault?currentVault.prizePool(seasonId):0n
 ]);
 if(!current())return;
 season=seasonInfo;
 const now=Number(block.timestamp),start=Number(seasonInfo.startTime),end=Number(seasonInfo.endTime);
 setText("seasonClock",timeString(Math.max(0,now<start?start-now:end-now)));
 setText("seasonStatus",["Inexistente","Programada","Activa","Finalizada"][Number(seasonState)]||"—");
 setText("wldBalance",fmt(wb,18));setText("tokenBalance",fmt(tb,tokenDecimals));setText("rankingScore",fmt(score,tokenDecimals));
 setText("prizePool",fmt(prizePool,18));setText("blockStatus","Bloque #"+block.number);
}

async function refreshLandSummary(signal,sessionEpoch,requestedWallet){
 const current=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const currentLand=land,currentSale=sale;
 const [landTotal,landMax,landCount,price,saleRemaining,saleStarted,isPaused]=await Promise.all([
  currentLand.totalMinted(),currentLand.MAX_LANDS(),currentLand.landCountOf(requestedWallet),
  currentSale.landPrice(),currentSale.saleParcelsRemaining(),currentSale.saleStarted(),currentSale.paused()
 ]);
 if(!current())return;
 setText("landPrice",fmt(price,18)+" WLD");
 setText("landSupply",Number(landTotal).toLocaleString("es-AR")+" / "+Number(landMax).toLocaleString("es-AR"));
 globeState.totalMinted=Number(landTotal);globeState.maxLands=Number(landMax);
 setText("globeCount",Number(landTotal).toLocaleString("es-AR")+" ocupadas · 18.000 parcelas");
 setText("ownedCount",Number(landCount)+" parcelas");
 saleAvailable=!!saleStarted&&!isPaused&&Number(saleRemaining)>0;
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
 if(typeof refreshProductionClaimButton==="function")await refreshProductionClaimButton(signal);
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

async function renderLands(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentLand=land,currentProduction=production,currentProgression=progression;
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const host=$("landList");
 if(!ownedIds.length){if(isCurrent())host.innerHTML='<div class="empty">Todavía no tenés parcelas. Comprá la próxima parcela cuando la venta esté activa.</div>';return}
 const cards=[],displayIds=ownedIds.slice(0,60);
 for(let offset=0;offset<displayIds.length;offset+=20){
  const batch=displayIds.slice(offset,offset+20);
  const data=await Promise.all(batch.map(async id=>{
   const [minted,pending,defense]=await Promise.all([
    currentLand.mintedAt(id),
    currentProduction?currentProduction.pendingProduction(id):[0n,0n],
    currentProgression?currentProgression.defensePercentageOf(id):null
   ]);
   return {id,minted,amount:pending[1]??pending.amount??0n,hours:pending[0]??pending.completeHours??0n,defensePercent:defense};
  }));
  if(!isCurrent())return;
  for(const item of data){
   const defenseText=item.defensePercent===null?"—":fmt(item.defensePercent,18,2)+"%";
   cards.push('<article class="land"><div class="planet '+(item.id%3===0?"ice":item.id%3===1?"":"desert")+'"></div><b>Parcela #'+item.id+'</b><small>Adquirida · '+new Date(Number(item.minted)*1000).toLocaleDateString("es-AR")+'</small><small>Producción sin reclamar</small><div class="amount">'+fmt(item.amount,tokenDecimals)+' '+tokenSymbol+'</div><small>Defensa automática</small><div class="amount">'+defenseText+'</div><small>'+item.hours.toString()+' horas completas para reclamar</small></article>');
  }
 }
 if(!isCurrent())return;
 host.innerHTML=cards.join("")+(ownedIds.length>60?'<div class="empty" style="grid-column:1/-1">Mostrando 60 de '+ownedIds.length+' parcelas. El reclamo de producción procesa las parcelas elegibles en lotes de hasta 100.</div>':"");
 if(typeof refreshProductionClaimButton==="function")await refreshProductionClaimButton(signal);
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
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(wld,"approve",[addr("landSale"),0n],provider);
  const remaining=await wld.allowance(wallet,addr("landSale"));
  if(remaining!==0n)throw Object.assign(new Error("La transacción se confirmó, pero el allowance no quedó en cero."),{code:"ALLOWANCE_STATE_MISMATCH",transactionHash:result.transactionHash});
  log("Autorización revocada y verificada on-chain · "+result.transactionHash);
  await refreshLandApproval();
 }catch(e){log(txErrorMessage(e,"Revocación"));await refreshLandApproval().catch(()=>{})}
 finally{if(button)button.disabled=false}
}
async function buyLand(landId){
  const id=Number(landId);
  if(!Number.isInteger(id)||id<1||id>globeState.maxLands||globeOccupiedIds.has(id)){notice("targetNotice","Seleccioná una parcela libre y válida.");return}
  await buySelectedLandUnit(id);
}

function updateTargetBuyButton(){
 const btn=$("targetBuyBtn");if(!btn)return;
 const id=Number(globeState.selected||0);
 const available=!!id&&id<=globeState.maxLands&&!globeOccupiedIds.has(id);
 const canBuy=available&&!!wallet&&!!sale&&saleAvailable&&window.WC_WORLD_APP_BATCH_READY===true;
 btn.disabled=!canBuy;
 btn.style.display=available?"":"none";
 btn.title=canBuy?"Comprar la parcela #"+id:"La parcela está libre; la compra se habilitará cuando la venta esté activa y la billetera conectada.";
 updateLandBatchControls();
 const showDetails=!!id;
 $("targetHeader").style.display=showDetails?"":"none";
 $("targetParcelInfo").style.display=showDetails?"":"none";
 $("targetStats").style.display=showDetails?"":"none";
 $("targetNotice").style.display=showDetails?"":"none";
 if(available)$("targetAttackBtn").style.display="none";
}

async function buySelectedLand(){
 const id=Number(globeState.selected||0);
 if(!id){log("No se inició la compra: primero seleccioná una parcela libre en el mapa.");notice("targetNotice","Primero seleccioná una parcela libre en el mapa.");return;}
 if(id<1||id>globeState.maxLands){notice("targetNotice","Número de parcela inválido.");return;}
 if(globeOccupiedIds.has(id)){notice("targetNotice","Esta parcela ya está ocupada.");updateTargetBuyButton();return;}
 if(!saleAvailable){notice("targetNotice","La venta no está disponible en este momento.");return;}
 await buyLand(id);
}

function updateLandBatchControls(){
  let pending=false;
  try{pending=!!wallet&&!!window.WC_LAND_PURCHASE_JOURNAL?.unresolved(wallet,seasonId).length}catch{pending=true}
  const reconcile=$("reconcileLandBatchBtn");
  if(reconcile){
    reconcile.style.display=pending?"":"none";
    reconcile.disabled=!wallet||!provider||!sale||landPurchaseInFlight;
  }
  const buy=$("buyParcelBatchBtn");
  if(buy)buy.disabled=!wallet||!sale||!saleAvailable||window.WC_WORLD_APP_BATCH_READY!==true||landPurchaseInFlight||pending;
}
async function reconcilePendingLandPurchasesFromButton(){
 const button=$("reconcileLandBatchBtn"),journal=window.WC_LAND_PURCHASE_JOURNAL;
 if(!journal||!wallet){notice("targetNotice","Conectá World App para revisar la operación.");return}
 if(landPurchaseInFlight)return;
 landPurchaseInFlight=true;updateLandBatchControls();
 if(button)button.disabled=true;
 try{
  const before=journal.unresolved(wallet,seasonId);
  if(!before.length){notice("targetNotice","No hay operaciones pendientes para esta billetera y temporada.");return}
  notice("targetNotice","Consultando UserOperation y receipt en World Chain…");
  const result=await reconcilePendingLandPurchases(),remaining=journal.unresolved(wallet,seasonId).length;
  notice("targetNotice",remaining?"La operación sigue sin resolverse ("+remaining+"). No se habilitó otra compra.":"Conciliación terminada. Las operaciones confirmadas o fallidas ya están registradas. Revisá tus parcelas antes de volver a comprar.",remaining?"warn":"good");
  if(result.resolved&&wallet&&manager)await refreshAll().catch(()=>{});
 }catch(error){notice("targetNotice","No se pudo conciliar; la compra continúa bloqueada: "+(error.message||String(error)),"warn")}
 finally{landPurchaseInFlight=false;if(button)button.disabled=false;updateLandBatchControls()}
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
   const quantity=Number(row.quantity||row.ids.length),expectedIds=row.ids.length?[...row.ids]:[...events.keys()];
   const price=BigInt(row.price),total=price*BigInt(quantity);
   const {prize,development,liquidity,creator}=landPurchaseAmounts(price);
   const individual=expectedIds.length===quantity&&expectedIds.every(id=>{const event=events.get(Number(id));return event&&Number(event.prizeSeasonId)===Number(row.seasonId)&&BigInt(event.totalPaid)===price&&BigInt(event.prizeAmount)===prize&&BigInt(event.developmentAmount)===development&&BigInt(event.liquidityAmount)===liquidity&&BigInt(event.creatorAmount)===creator});
   const ordered=[...expectedIds].sort((a,b)=>a-b);
   const summaryValid=quantity===1
    ? !summary
    : !!summary&&Number(summary.prizeSeasonId)===Number(row.seasonId)&&Number(summary.quantity)===quantity&&BigInt(summary.totalPaid)===total&&Number(summary.firstLandId)===Number(expectedIds[0])&&Number(summary.lastLandId)===Number(expectedIds[expectedIds.length-1]);
   const valid=individual&&events.size===quantity&&summaryValid;
   if(valid){journal.update(row.id,{ids:expectedIds,status:"confirmed",transactionHash:operation.transactionHash,reconciledAt:Date.now()});resolved++}
   else{journal.update(row.id,{status:"reconciliation_required",transactionHash:operation.transactionHash,lastErrorCode:"PURCHASE_EVENTS_MISMATCH"});pending++}
  }catch(error){
   if(["USER_OP_FAILED","TRANSACTION_REVERTED"].includes(error?.code)){journal.update(row.id,{status:"failed",lastErrorCode:String(error.code),lastError:String(error.message||error).slice(0,500)});resolved++}
   else{journal.update(row.id,{status:"pending",lastErrorCode:String(error?.code||"UNKNOWN"),lastError:String(error?.message||error).slice(0,500)});pending++}
  }
 }
 return {resolved,pending};
}

async function buySelectedLandUnit(id){
  if(landPurchaseInFlight){notice("targetNotice","Ya hay una compra en curso.");return}
  const journal=window.WC_LAND_PURCHASE_JOURNAL;
  if(!journal||!wallet||!sale||!wld){notice("targetNotice","Registro seguro, venta o billetera no disponibles.");return}
  let unresolved;
  try{unresolved=journal.unresolved(wallet,seasonId)}catch(error){notice("targetNotice","No se pudo leer el registro seguro: "+error.message,"warn");return}
  if(unresolved.length){
    landPurchaseInFlight=true;updateLandBatchControls();
    try{const result=await reconcilePendingLandPurchases();const remaining=journal.unresolved(wallet,seasonId).length;notice("targetNotice",remaining?"Hay una compra anterior sin resolver. No se enviará otra operación.":"Compra anterior conciliada. Volvé a seleccionar la parcela.",remaining?"warn":"good");if(result.resolved)await refreshAll().catch(()=>{})}
    catch(error){notice("targetNotice","No se pudo conciliar: "+(error.message||String(error)),"warn")}
    finally{landPurchaseInFlight=false;updateLandBatchControls()}
    return;
  }
  if(window.WC_WORLD_APP_BATCH_READY!==true||!saleAvailable){notice("targetNotice","La compra unitaria no está habilitada en este momento.");return}
  landPurchaseInFlight=true;updateLandBatchControls();
  const epoch=walletSessionEpoch,requestedWallet=wallet,currentSale=sale,currentWld=wld,isCurrent=()=>epoch===walletSessionEpoch&&requestedWallet===wallet;
  const revoke=$("revokeApprovalBtn");if(revoke)revoke.disabled=true;
  let row=null,confirmed=false;
  try{
    const price=await currentSale.landPrice();
    row=journal.create({wallet:requestedWallet,seasonId,saleAddress:currentSale.target,ids:[id],price:price.toString()});
    const result=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([
      {to:currentWld.target,data:currentWld.interface.encodeFunctionData("approve",[addr("landSale"),price])},
      {to:currentSale.target,data:currentSale.interface.encodeFunctionData("buyLand",[id])}
    ],{provider,onSubmitted:info=>journal.update(row.id,{status:"submitted",userOpHash:info.userOpHash,transactionHash:info.transactionHash||null,submittedAt:Date.now()})});
    if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió durante la compra."),{code:"STALE_SESSION"});
    const {prize,development,liquidity,creator}=landPurchaseAmounts(price);
    let individual=null,summary=null;
    for(const entry of result.receipt.logs){try{if(entry.address.toLowerCase()!==currentSale.target.toLowerCase())continue;const parsed=currentSale.interface.parseLog(entry);if(parsed?.name==="LandPurchased"&&Number(parsed.args.landId)===id&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase())individual=parsed.args;if(parsed?.name==="LandsPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase())summary=parsed.args}catch{}}
    const validIndividual=individual&&Number(individual.prizeSeasonId)===Number(seasonId)&&BigInt(individual.totalPaid)===price&&BigInt(individual.prizeAmount)===prize&&BigInt(individual.developmentAmount)===development&&BigInt(individual.liquidityAmount)===liquidity&&BigInt(individual.creatorAmount)===creator;
    if(!validIndividual||summary)throw Object.assign(new Error("Los eventos de la compra unitaria no coinciden; se requiere conciliación."),{code:"PURCHASE_EVENTS_MISMATCH",transactionHash:result.transactionHash});
    journal.update(row.id,{status:"confirmed",userOpHash:result.userOpHash,transactionHash:result.transactionHash,confirmedAt:Date.now()});confirmed=true;
    notice("targetNotice","Parcela #"+id+" comprada y NFT entregado.","good");
  }catch(error){
    if(row){const definite=["USER_OP_FAILED","TRANSACTION_REVERTED"].includes(error?.code)||(!error?.userOpHash&&["STALE_SESSION","WORLD_APP_REQUIRED","INVALID_BATCH"].includes(error?.code));try{journal.update(row.id,{status:definite?"failed":"unknown",userOpHash:error?.userOpHash||journal.get(row.id)?.userOpHash||null,transactionHash:error?.transactionHash||journal.get(row.id)?.transactionHash||null,lastErrorCode:String(error?.code||"UNKNOWN"),lastError:String(error?.message||error).slice(0,500)})}catch{}}
    if(isCurrent()){log(txErrorMessage(error,"Compra unitaria"));notice("targetNotice","No se pudo confirmar la compra. El registro impedirá repetirla hasta conciliarla.","warn")}
  }finally{landPurchaseInFlight=false;if(revoke)revoke.disabled=false;updateLandBatchControls();if(isCurrent())updateTargetBuyButton()}
  if((confirmed||refreshAllPending)&&wallet&&manager){refreshAllPending=false;await refreshAll().catch(error=>log("No se pudo actualizar tras la compra: "+(error.message||String(error))));if(confirmed&&isCurrent())await refreshLandApproval().catch(()=>{})}
}
async function buyAvailableParcelQuantity(){
 const input=$("parcelBatchQuantity"),button=$("buyParcelBatchBtn"),status=$("parcelBatchStatus");
 const requested=Number(input?.value||0),journal=window.WC_LAND_PURCHASE_JOURNAL;
 if(!Number.isSafeInteger(requested)||requested<1||requested>16500){notice("targetNotice","Elegí una cantidad entre 1 y 16.500 parcelas.");return}
 if(landPurchaseInFlight){notice("targetNotice","Ya hay una compra en curso.");return}
 if(!journal||!wallet||!sale||!wld||window.WC_WORLD_APP_BATCH_READY!==true||!saleAvailable){notice("targetNotice","La compra agrupada no está habilitada.");return}
 let unresolved;
 try{unresolved=journal.unresolved(wallet,seasonId)}catch(error){notice("targetNotice","No se pudo validar el registro seguro: "+error.message,"warn");return}
 if(unresolved.length){notice("targetNotice","Hay operaciones pendientes. Conciliá la compra anterior antes de iniciar otra.","warn");updateLandBatchControls();return}
 landPurchaseInFlight=true;updateLandBatchControls();if(button)button.disabled=true;
 const epoch=walletSessionEpoch,requestedWallet=wallet,currentSale=sale,currentWld=wld,isCurrent=()=>epoch===walletSessionEpoch&&requestedWallet===wallet;
 let confirmedCount=0,failed=false,confirmedLots=0,plannedLots=0;
 try{
  const [price,saleRemaining,block,wldBalance]=await Promise.all([currentSale.landPrice(),currentSale.saleParcelsRemaining(),provider.getBlock("latest"),currentWld.balanceOf(requestedWallet)]);
  const remaining=Number(saleRemaining);
  if(requested>remaining)throw Error("Solo quedan "+remaining+" parcelas disponibles para la venta.");
  const requestedCost=price*BigInt(requested);
  if(wldBalance<requestedCost)throw Error("Saldo WLD insuficiente. Necesitás "+fmtExact(requestedCost,18)+" WLD para comprar "+requested+" parcelas.");
  const blockBudget=BigInt(block.gasLimit)*60n/100n,gasBudget=blockBudget<15000000n?blockBudget:15000000n;
  const prepared=[];
  async function plan(idsCount){
   const quantity=Math.min(idsCount,100);
   let gas;
   try{gas=BigInt(await currentWld.approve.estimateGas(addr("landSale"),price*BigInt(quantity),{from:requestedWallet}))+BigInt(await currentSale.buyAvailableLands.estimateGas(quantity,{from:requestedWallet}));}
   catch(error){
    if(quantity===1)throw Error("No se pudo estimar el gas de una parcela. No se envió ninguna compra.");
    const half=Math.ceil(quantity/2);await plan(half);await plan(quantity-half);if(idsCount>quantity)await plan(idsCount-quantity);return;
   }
   const safe=gas*125n/100n<=gasBudget;
   if(!safe){
    if(quantity===1)throw Error("Una parcela supera el presupuesto de gas seguro. Compra detenida sin enviar.");
    const half=Math.ceil(quantity/2);await plan(half);await plan(quantity-half);if(idsCount>quantity)await plan(idsCount-quantity);return;
   }
   prepared.push(quantity);
   if(idsCount>quantity)await plan(idsCount-quantity);
  }
  await plan(requested);
  plannedLots=prepared.length;
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(status)status.textContent="Cantidad: "+requested+" · "+plannedLots+" lotes calculados automáticamente. Iniciando…";
  log("Compra de "+requested+" parcelas: "+plannedLots+" lotes adaptados al gas disponible.");
  async function execute(quantity){
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
   const total=price*BigInt(quantity),row=journal.create({wallet:requestedWallet,seasonId,saleAddress:currentSale.target,ids:[],autoAssign:true,quantity,price:price.toString()});
   if(status)status.textContent="Lotes confirmados: "+confirmedLots+" · parcelas entregadas: "+confirmedCount+"/"+requested+" · procesando "+quantity+"…";
   try{
    const result=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([
     {to:currentWld.target,data:currentWld.interface.encodeFunctionData("approve",[addr("landSale"),total])},
     {to:currentSale.target,data:currentSale.interface.encodeFunctionData("buyAvailableLands",[quantity])}
    ],{provider,onSubmitted:info=>journal.update(row.id,{status:"submitted",userOpHash:info.userOpHash,transactionHash:info.transactionHash||null,submittedAt:Date.now()})});
    if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió durante la compra."),{code:"STALE_SESSION"});
    const events=[];let summary=null;
    for(const entry of result.receipt.logs){try{
     if(entry.address.toLowerCase()!==currentSale.target.toLowerCase())continue;
     const parsed=currentSale.interface.parseLog(entry);
     if(parsed?.name==="LandPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase())events.push(parsed.args);
     if(parsed?.name==="LandsPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase())summary=parsed.args;
    }catch{}}
    const {prize,development,liquidity,creator}=landPurchaseAmounts(price);
    const ids=events.map(event=>Number(event.landId)),unique=new Set(ids);
    const individual=events.length===quantity&&unique.size===quantity&&events.every(event=>Number(event.prizeSeasonId)===Number(seasonId)&&BigInt(event.totalPaid)===price&&BigInt(event.prizeAmount)===prize&&BigInt(event.developmentAmount)===development&&BigInt(event.liquidityAmount)===liquidity&&BigInt(event.creatorAmount)===creator);
    const total=price*BigInt(quantity);
    const summaryValid=quantity===1?!summary:!!summary&&Number(summary.prizeSeasonId)===Number(seasonId)&&Number(summary.quantity)===quantity&&BigInt(summary.totalPaid)===total&&Number(summary.firstLandId)===ids[0]&&Number(summary.lastLandId)===ids[ids.length-1];
    if(!individual||!summaryValid)throw Object.assign(new Error("Los eventos de la compra agrupada no coinciden; se requiere conciliación."),{code:"PURCHASE_EVENTS_MISMATCH",transactionHash:result.transactionHash});
    journal.update(row.id,{ids,status:"confirmed",userOpHash:result.userOpHash,transactionHash:result.transactionHash,confirmedAt:Date.now()});
    confirmedCount+=quantity;confirmedLots++;
   }catch(error){
    const definite=["USER_OP_FAILED","TRANSACTION_REVERTED"].includes(error?.code)||(!error?.userOpHash&&["STALE_SESSION","WORLD_APP_REQUIRED","INVALID_BATCH"].includes(error?.code));
    journal.update(row.id,{status:definite?"failed":"unknown",userOpHash:error?.userOpHash||journal.get(row.id)?.userOpHash||null,transactionHash:error?.transactionHash||journal.get(row.id)?.transactionHash||null,lastErrorCode:String(error?.code||"UNKNOWN"),lastError:String(error?.message||error).slice(0,500)});
    if(definite&&quantity>1){
     const half=Math.ceil(quantity/2);
     log("Lote de compra de "+quantity+" revertido; se subdivide automáticamente en "+half+"+"+(quantity-half)+".");
     await execute(half);await execute(quantity-half);return;
    }
    throw error;
   }
  }
  for(const quantity of prepared)await execute(quantity);
  if(isCurrent())notice("targetNotice","Compra completada: "+confirmedCount+" parcelas entregadas en "+confirmedLots+" transacciones.","good");
 }catch(error){
  failed=true;if(isCurrent()){log(txErrorMessage(error,"Compra agrupada"));notice("targetNotice","La compra se detuvo después de "+confirmedCount+" parcelas confirmadas. Las operaciones pendientes quedan bloqueadas hasta conciliarse.","warn")}
 }finally{
  landPurchaseInFlight=false;if(button)button.disabled=false;updateLandBatchControls();
  if(status)status.textContent=failed?"Proceso detenido · "+confirmedCount+"/"+requested+" parcelas confirmadas · "+confirmedLots+" lotes":"Compra finalizada · "+confirmedCount+" parcelas · "+confirmedLots+" lotes";
 }
 if(confirmedCount&&wallet&&manager)await refreshAll().catch(error=>log("No se pudo actualizar tras la compra agrupada: "+(error.message||String(error))));
}
async function buySelectedLandFromMap(){const id=Number(globeState.selected||0);if(!id){notice("targetNotice","Seleccioná una parcela libre en el mapa.");return}await buySelectedLandUnit(id)}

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
  if(level>=10)throw Error("La parcela ya alcanzó el nivel máximo.");
  const [nextUpgradeAt,latestBlock]=await Promise.all([currentProgression.nextUpgradeAt(id),provider.getBlock("latest")]);
  const cooldownRemaining=Number(nextUpgradeAt)-Number(latestBlock.timestamp);
  if(cooldownRemaining>0)throw Error("Esta parcela todavía tiene un cooldown de "+timeString(cooldownRemaining)+". La mejora se habilitará al terminar las seis horas.");
  const specialization=level===1?Number($("landSpecialization").value):Number(await currentProgression.specializationOf(id));
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(![0,1,2].includes(specialization))throw Error("La especialización seleccionada no es válida.");
  const cost=upgradeCostFor(level,specialization);
  if(await currentToken.freeBalanceOf(requestedWallet)<cost)throw Error("No tenés suficientes CLY libres para mejorar esta parcela.");
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentProgression,"upgradeLand",[id,specialization],provider);
  const updatedLevel=Number(await currentProgression.levelOf(id));
  if(updatedLevel!==level+1)throw Object.assign(new Error("La transacción se confirmó, pero el nivel on-chain no coincide con la mejora solicitada."),{code:"UPGRADE_STATE_MISMATCH",transactionHash:result.transactionHash});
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
