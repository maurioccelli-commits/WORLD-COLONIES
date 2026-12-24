async function loadOwnedLands(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProvider=provider,currentLand=land;
 const deploymentBlock=Number(cfg.deploymentBlock||0);
 if(!deploymentBlock)throw Error("Falta deploymentBlock en config.js para indexar tus parcelas.");
 const latest=await currentProvider.getBlockNumber();
 if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return [];
 if(landEventIndexDeploymentBlock!==deploymentBlock||latest<landEventIndexBlock){
  landEventOwners=new Map();globeOccupiedIds=new Set();
  landEventIndexBlock=deploymentBlock-1;landEventIndexDeploymentBlock=deploymentBlock;
 }
 const filter=currentLand.filters.LandMinted(),chunk=50000;
 for(let from=landEventIndexBlock+1;from<=latest;from+=chunk){
  const to=Math.min(latest,from+chunk-1);
  const logs=await currentLand.queryFilter(filter,from,to);
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return [];
  for(const entry of logs){
   const id=Number(entry.args.landId),owner=entry.args.owner.toLowerCase();
   globeOccupiedIds.add(id);landEventOwners.set(id,owner);
  }
  landEventIndexBlock=to;
 }
 return [...landEventOwners.entries()].filter(([,owner])=>owner===requestedWallet.toLowerCase()).map(([id])=>id).sort((a,b)=>a-b);
}

async function refreshAll(){
 if(!wallet||!manager)return;
 if(refreshAllInFlight||landPurchaseInFlight||avatarPurchaseInFlight){refreshAllPending=true;return}
 refreshAllInFlight=true;
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet;
 const isCurrentSession=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 try{
  const [block,seasonInfo,seasonState,wb,tb,eb,landTotal,landMax,landCount,price,saleStarted,isPaused,prizePool]=await Promise.all([
   provider.getBlock("latest"),manager.seasons(seasonId),manager.seasonState(seasonId),wld.balanceOf(wallet),token.balanceOf(wallet),token.eligibleBalanceOf(wallet),land.totalMinted(),land.MAX_LANDS(),land.landCountOf(wallet),sale.landPrice(),sale.saleStarted(),sale.paused(),vault?vault.prizePool(seasonId):0n
  ]);
  if(!isCurrentSession())return;
  season=seasonInfo;
  const now=Number(block.timestamp),start=Number(season.startTime),end=Number(season.endTime);
  setText("seasonClock",timeString(Math.max(0,now<start?start-now:end-now)));
  setText("seasonStatus",["Inexistente","Programada","Activa","Finalizada"][Number(seasonState)]||"—");
  setText("wldBalance",fmt(wb,18));setText("tokenBalance",fmt(tb,tokenDecimals));setText("eligibleBalance",fmt(eb,tokenDecimals));
  setText("landPrice",fmt(price,18)+" WLD");setText("landSupply",Number(landTotal).toLocaleString("es-AR")+" / "+Number(landMax).toLocaleString("es-AR"));globeState.totalMinted=Number(landTotal);globeState.maxLands=Number(landMax);setText("globeCount",Number(landTotal).toLocaleString("es-AR")+" ocupadas · 18.000 parcelas");drawGlobe();
  setText("ownedCount",Number(landCount)+" parcelas");setText("prizePool",fmt(prizePool,18)+" WLD");
  const marketUrl=cfg.seasonTokenPoolUrls?.[String(seasonId)]||cfg.seasonTokenPoolUrl||"";
  if(marketUrl){$("marketLink").href=marketUrl;$("marketLink").classList.remove("hidden");notice("marketNotice","Pool de la temporada configurado.","good")}else{$("marketLink").classList.add("hidden");notice("marketNotice","Mercado de temporada: pool Uniswap pendiente de creación.")}
  if(production){const rate=await production.tokensPerLandPerHour();if(!isCurrentSession())return;setText("productionRate",fmt(rate,tokenDecimals)+" / h")}else setText("productionRate","—");
  saleAvailable=!!saleStarted&&!isPaused&&Number(landTotal)<Number(landMax);
  await refreshLandApproval().catch(e=>log("No se pudo consultar la autorización: "+(e.shortMessage||e.message||String(e))));
  if(!isCurrentSession())return;
  await refreshAvatarSale();
  if(!isCurrentSession())return;
  setDisabled("buyBtn",!saleAvailable);
  updateTargetBuyButton();
  if(!saleStarted)notice("saleNotice","La venta todavía no fue activada por el administrador.");
  else if(isPaused)notice("saleNotice","La venta está pausada temporalmente.");
  else notice("saleNotice","Venta activa. El pago se realiza en WLD y la parcela se acuña soulbound.","good");
  ownedIds=await loadOwnedLands();
  if(!isCurrentSession())return;
  drawGlobe();updateTargetBuyButton();
  await renderLands();
  if(!isCurrentSession())return;
  await refreshCombat();
  if(!isCurrentSession())return;
  await refreshRanking();
  if(!isCurrentSession())return;
  setText("blockStatus","Bloque #"+block.number);
  setDisabled("claimAllBtn",!production||ownedIds.length===0);
 }catch(e){
  const message=e.shortMessage||e.info?.error?.message||e.error?.message||e.message||String(e);
  log("Error al actualizar: "+message);
  notice("saleNotice","No se pudieron actualizar todos los datos. Se volverá a intentar automáticamente. "+message);
 }
 finally{
  refreshAllInFlight=false;
  if(refreshAllPending&&!landPurchaseInFlight&&!avatarPurchaseInFlight){
   refreshAllPending=false;
   setTimeout(()=>refreshAll().catch(e=>log("No se pudo reanudar la actualización: "+(e.message||String(e)))),0);
  }
 }
}

async function renderLands(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentToken=token,currentLand=land,currentProduction=production;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 const host=$("landList");
 if(!ownedIds.length){if(isCurrent())host.innerHTML='<div class="empty">Todavía no tenés parcelas. Comprá la próxima parcela cuando la venta esté activa.</div>';return}
 const cards=[],displayIds=ownedIds.slice(0,60);
 const ownerBalance=currentToken&&requestedWallet?await currentToken.balanceOf(requestedWallet):0n;
 if(!isCurrent())return;
 const defensePerLand=ownedIds.length?ownerBalance/BigInt(ownedIds.length):0n;
 for(let offset=0;offset<displayIds.length;offset+=20){
  const batch=displayIds.slice(offset,offset+20);
  const data=await Promise.all(batch.map(async id=>{
   const [minted,pending]=await Promise.all([currentLand.mintedAt(id),currentProduction?currentProduction.pendingProduction(id):[0n,0n]]);
   return {id,minted,amount:pending[1]??pending.amount??0n,hours:pending[0]??pending.completeHours??0n};
  }));
  if(!isCurrent())return;
  for(const item of data){
   cards.push('<article class="land"><div class="planet '+(item.id%3===0?"ice":item.id%3===1?"":"desert")+'"></div><b>Parcela #'+item.id+'</b><small>Adquirida · '+new Date(Number(item.minted)*1000).toLocaleDateString("es-AR")+'</small><small>Producción disponible</small><div class="amount">'+fmt(item.amount,tokenDecimals)+' '+tokenSymbol+'</div><small>Defensa disponible</small><div class="amount">'+fmt(defensePerLand,tokenDecimals)+'%</div><small>'+item.hours.toString()+' horas listas para reclamar</small></article>');
  }
 }
 if(!isCurrent())return;
 host.innerHTML=cards.join("")+(ownedIds.length>60?'<div class="empty" style="grid-column:1/-1">Mostrando 60 de '+ownedIds.length+' parcelas. El reclamo procesa todas en lotes de hasta 50.</div>':"");
}

let landPurchaseInFlight=false;
let avatarPurchaseInFlight=false;
function txErrorMessage(e,action){
 const code=e?.code??e?.info?.error?.code;
 if(code===4001||code==="ACTION_REJECTED"||e?.action==="sendTransaction"&&e?.reason==="rejected")return action+" cancelada por el usuario en la billetera.";
 const receipt=e?.receipt||e?.info?.receipt;
 if(receipt&&Number(receipt.status)===0)return action+" revertida por el contrato. No se ejecutó la operación; la red sí cobró gas. Tx: "+(receipt.hash||e?.transactionHash||"consultá el explorador.");
 return e?.shortMessage||e?.info?.error?.message||e?.error?.message||e?.message||action+" no completada.";
}
async function refreshLandApproval(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentWld=wld,currentSale=sale;
 if(!requestedWallet||!currentWld||!currentSale)return;
 const allowance=await currentWld.allowance(requestedWallet,addr("landSale"));
 const price=await currentSale.landPrice();
 if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const panel=$("approvalPanel"),status=$("approvalStatus"),button=$("revokeApprovalBtn");
 if(!panel||!status||!button)return;
 panel.style.display=allowance>0n?"block":"none";
 if(allowance===0n){status.textContent="No hay autorización activa.";return}
 status.textContent="Autorizado: "+fmtExact(allowance,18)+" mWLD. "+(allowance>=price?"Alcanza para una parcela.":"No alcanza para el precio actual.");
 button.disabled=landPurchaseInFlight;
}

async function refreshAvatarApproval(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentWld=wld,currentAvatarSale=avatarSale;
 if(!requestedWallet||!currentWld||!currentAvatarSale)return;
 const allowance=await currentWld.allowance(requestedWallet,addr("combatAvatarSale"));
 const price=await currentAvatarSale.AVATAR_PRICE();
 if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const panel=$("avatarApprovalPanel"),status=$("avatarApprovalStatus"),button=$("revokeAvatarApprovalBtn");
 if(!panel||!status||!button)return;
 panel.style.display=allowance>0n?"block":"none";
 if(allowance===0n){status.textContent="No hay autorización activa.";return}
 status.textContent="Autorizado: "+fmtExact(allowance,18)+" WLD. "+(allowance>=price?"Alcanza para la cantidad seleccionada.":"No alcanza para la cantidad seleccionada.");
 button.disabled=avatarPurchaseInFlight;
}

async function refreshAvatarSale(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentAvatarSale=avatarSale,currentAvatarNFT=avatarNFT,currentWld=wld;
 if(!currentAvatarSale||!currentAvatarNFT||!currentWld||!requestedWallet){
  setText("avatarOwnedCount","0 avatares");
  setText("avatarPrice","—");setText("avatarTotalMinted","—");setText("avatarPurchaseTotal","—");
  setDisabled("buyAvatarsBtn",true);
  if(requestedWallet)notice("avatarSaleNotice","Los contratos de venta de avatares no están configurados en esta red.");
  return;
 }
 try{
  const [price,started,isPaused,owned,totalMinted]=await Promise.all([
   currentAvatarSale.AVATAR_PRICE(),currentAvatarSale.saleStarted(),currentAvatarSale.paused(),currentAvatarNFT.avatarCountOf(requestedWallet),currentAvatarNFT.totalMinted()
  ]);
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  const quantity=readAvatarQuantity(),total=quantity>0n?price*quantity:0n;
  setText("avatarOwnedCount",owned.toString()+" avatares");
  setText("avatarPrice",fmt(price,18)+" WLD");
  setText("avatarTotalMinted",totalMinted.toString());
  setText("avatarPurchaseTotal",quantity>0n?fmt(total,18)+" WLD":"Cantidad inválida");
  const available=!!started&&!isPaused;
  setDisabled("buyAvatarsBtn",!available||quantity===0n||avatarPurchaseInFlight);
  if(!started)notice("avatarSaleNotice","La venta de avatares todavía no fue activada.");
  else if(isPaused)notice("avatarSaleNotice","La venta de avatares está pausada temporalmente.");
  else notice("avatarSaleNotice","Venta activa: "+fmt(price,18)+" WLD por avatar. No hay límite de avatares por billetera.","good");
  await refreshAvatarApproval();
 }catch(e){
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  setDisabled("buyAvatarsBtn",true);
  notice("avatarSaleNotice","No se pudo consultar la venta de avatares: "+(e.shortMessage||e.message||String(e)));
  log("Avatares: "+(e.shortMessage||e.message||String(e)));
 }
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
 if(refreshAllInFlight){log("La página está actualizando los datos; esperá unos segundos antes de comprar.");return}
 if(landPurchaseInFlight){log("Ya hay una compra de parcela en curso; esperá su confirmación.");return}
 if(!Number.isInteger(Number(landId))||Number(landId)<1||Number(landId)>globeState.maxLands){log("Seleccioná una parcela válida del globo.");notice("targetNotice","Seleccioná una parcela válida antes de comprar.");return}
 if(!sale||!wld||!wallet){log("Compra detenida: billetera o contratos no disponibles.");notice("targetNotice","Conectá la billetera para comprar.");return}
 landPurchaseInFlight=true;
 const buyButton=$("targetBuyBtn"),revokeButton=$("revokeApprovalBtn");
 if(buyButton)buyButton.disabled=true;if(revokeButton)revokeButton.disabled=true;
 let action="Compra",confirmed=false;
 try{
  const price=await sale.landPrice();
  let allowance=await wld.allowance(wallet,addr("landSale"));
  if(allowance<price){
   action="Aprobación";
   log("Aprobando exactamente el precio de una parcela. Esto todavía no compra ni transfiere WLD…");
   const approvalTx=await wld.approve(addr("landSale"),price);
   log("Aprobación enviada · "+approvalTx.hash);
   const approvalReceipt=await approvalTx.wait();
   if(Number(approvalReceipt.status)!==1)throw Object.assign(new Error("Aprobación revertida"),{receipt:approvalReceipt});
   log("Aprobación confirmada. Ahora se enviará la compra como una transacción separada.");
  }
  action="Compra";
  log("Comprando la parcela #"+landId+"…");
  const tx=await sale.buyLand(Number(landId));
  log("Compra enviada · "+tx.hash);
  const receipt=await tx.wait();
  if(Number(receipt.status)!==1)throw Object.assign(new Error("Compra revertida"),{receipt});
  confirmed=true;
  log("Compra confirmada. NFT soulbound acuñado · "+tx.hash);
 }catch(e){
  log(txErrorMessage(e,action));
 }finally{
  // El bloqueo solo cubre la firma y confirmación on-chain, nunca el refresco de pantalla.
  landPurchaseInFlight=false;
  if(buyButton)buyButton.disabled=false;
  if(revokeButton)revokeButton.disabled=false;
  updateTargetBuyButton();
 }
 if(confirmed){
  notice("targetNotice","Compra confirmada. Actualizando tus parcelas…","good");
  await refreshAll().catch(e=>log("La compra quedó confirmada; falló la actualización visual: "+(e.shortMessage||e.message||String(e))));
  await refreshLandApproval().catch(e=>log("No se pudo actualizar la autorización: "+(e.shortMessage||e.message||String(e))));
  updateTargetBuyButton();
 }
}

function updateTargetBuyButton(){
 const btn=$("targetBuyBtn");if(!btn)return;
 const id=Number(globeState.selected||0);
 const available=!!id&&id<=globeState.maxLands&&!globeOccupiedIds.has(id);
 const canBuy=available&&!!wallet&&!!sale&&saleAvailable;
 btn.disabled=!canBuy;
 btn.style.display=canBuy?"":"none";
 btn.title=canBuy?"Comprar la parcela #"+id:"La compra no está disponible para esta parcela.";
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

async function claimAllProduction(){
 try{
  if(!production)throw Error("ProductionEngine no configurado.");
  const ready=[];
  for(let i=0;i<ownedIds.length;i+=50){
   const batch=ownedIds.slice(i,i+50);
   const pending=await Promise.all(batch.map(id=>production.pendingProduction(id)));
   for(let j=0;j<batch.length;j++)if(pending[j].amount>0n)ready.push(batch[j]);
  }
  if(!ready.length)throw Error("Todavía no hay una hora completa de producción para reclamar.");
  for(let i=0;i<ready.length;i+=50){const batch=ready.slice(i,i+50);log("Reclamando producción de "+batch.length+" parcelas…");await(await production.claimProduction(batch)).wait()}
  log("Producción acreditada como saldo elegible.");await refreshAll();
 }catch(e){log(e.shortMessage||e.message||"No se pudo reclamar la producción.");}
}

