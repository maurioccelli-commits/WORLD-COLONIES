async function refreshCombat(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentCombat=combat,currentToken=token,currentAvatarNFT=avatarNFT,currentManager=manager;
 if(!currentCombat){
  const balance=currentToken&&requestedWallet?await currentToken.balanceOf(requestedWallet):0n;
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  if($("attackBtn"))$("attackBtn").disabled=true;
  setText("attacksUsed","—");setText("attacksLeft","—");setText("attackPower",fmt(balance,tokenDecimals));setText("attackReserved","—");setText("defenseReserved","—");setText("defenseLands",String(ownedIds.length));setDisabled("assignAttackBtn",true);setDisabled("setDefenseBtn",true);return
 }
 const [used,reserves,avatarCount,phase]=await Promise.all([currentCombat.attacksUsedInWindow(requestedWallet),currentCombat.combatReservesOf(requestedWallet),currentAvatarNFT?currentAvatarNFT.avatarCountOf(requestedWallet):0n,currentManager.seasonState(seasonId)]);
 if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 setText("attacksUsed",Number(used)+" / 5");setText("attacksLeft",String(Math.max(0,5-Number(used))));
 setText("attackPower",fmt(reserves.freeBalance,tokenDecimals));setText("attackReserved",fmt(reserves.activeAttack,tokenDecimals));setText("defenseReserved",fmt(reserves.defense,tokenDecimals));setText("defenseLands",String(ownedIds.length));
 const active=Number(phase)===2;setDisabled("assignAttackBtn",!active||avatarCount===0n||BigInt(reserves.activeAttack)>0n);setDisabled("setDefenseBtn",!active||ownedIds.length===0);
 if($("attackBtn"))$("attackBtn").disabled=Number(used)>=5||!active||BigInt(reserves.activeAttack)===0n;
}

async function refreshRanking(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentRanking=ranking,currentToken=token,currentProvider=provider,currentVault=vault,currentSeason=season;
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 if(!currentRanking){
  const balance=await currentToken.eligibleBalanceOf(requestedWallet);
  if(!isCurrent())return;
  setText("myScore",fmt(balance,tokenDecimals));setText("rankingState","No configurado");setText("rankingLiveStatus","LIVE · sin conexión");return
 }
 const [rankingFinalized,finalizationStarted]=await Promise.all([currentRanking.finalized(),currentRanking.finalizationStarted()]);
 if(!isCurrent())return;
 const [score,block,seasonFinalized]=await Promise.all([currentRanking.scores(requestedWallet),currentProvider.getBlock("latest"),currentVault?currentVault.seasonFinalized(seasonId):false]);
 if(!isCurrent())return;
 const closed=Number(block.timestamp)>=Number(currentSeason.endTime);
 setText("myScore",fmt(score,tokenDecimals));
 setText("rankingState",seasonFinalized?"Finalizado":rankingFinalized?"Reparto de premios en curso":closed?"Cierre del ranking por lotes":"En curso");
 setText("rankingLiveStatus","LIVE · "+new Date().toLocaleTimeString("es-AR"));
 if(currentVault){
  const [pool,prize,claimed]=await Promise.all([currentVault.prizePool(seasonId),currentVault.prizeAmount(seasonId,requestedWallet),currentVault.prizeClaimed(seasonId,requestedWallet)]);
  if(!isCurrent())return;
  setText("prizePool",fmt(pool,18)+" WLD");setText("myPrize",fmt(prize,18)+" WLD");
  setDisabled("claimPrizeBtn",!seasonFinalized||prize===0n||claimed);
  setDisabled("finalizeBtn",!closed||seasonFinalized);
  $("finalizeBtn").textContent=rankingFinalized?"Continuar reparto de premios":"Continuar cierre del ranking";
  notice("prizeNotice",claimed?"Tu premio ya fue reclamado.":prize>0n?"Tu premio está disponible para reclamar.":seasonFinalized?"La asignación de premios está completa.":"El cierre y la asignación avanzan por lotes después de la temporada.","good");
 }
 let accounts=[],scores=[];
 if(finalizationStarted&&!rankingFinalized){
  if(!isCurrent())return;
  $("rankingList").innerHTML='<div class="empty">El ranking quedó congelado y se está consolidando por lotes. Las posiciones finales aparecerán cuando termine el proceso.</div>';
  setText("rankingLiveStatus","CIERRE · procesando");return;
 }
 if(rankingFinalized){
  const count=Number(await currentRanking.winnerCount());
  if(!isCurrent())return;
  for(let offset=0;offset<count;offset+=100){
   const end=Math.min(count,offset+100);
   const batch=await Promise.all(Array.from({length:end-offset},(_,j)=>currentRanking.winnerAt(offset+j)));
   if(!isCurrent())return;
   for(const w of batch){accounts.push(w.account);scores.push(w.score);}
  }
 }else{
  const live=await currentRanking.topEntries(30);
  if(!isCurrent())return;
  accounts=live.accounts;scores=live.entryScores;
 }
 if(!isCurrent())return;
 const rows=rankingRowsHtml(accounts,scores,tokenDecimals);
 $("rankingList").innerHTML=rows.length?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Saldo elegible</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(rankingFinalized?"Clasificación final · ":"Top 30 actualizado en vivo · ")+"Consulta on-chain · "+new Date().toLocaleTimeString("es-AR")+'</div>':'<div class="empty">Todavía no hay puntuaciones elegibles. El ranking se actualizará automáticamente.</div>';
}

async function initPublicLive(requestedSeason=Number(cfg.seasonId||0)){
 if(!configured("seasonManager"))return;
 if(!readProvider)readProvider=new ethers.JsonRpcProvider(cfg.rpcUrl||"https://worldchain-sepolia.g.alchemy.com/public");
 const publicManager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,readProvider);
 const count=Number(await publicManager.seasonCount());
 if(!count)return;
 let selected=requestedSeason>0&&requestedSeason<=count?requestedSeason:Number(await publicManager.nextSeasonForSale());
 if(!selected||selected>count)selected=count;
 liveSeasonId=selected;
 const info=await publicManager.seasons(selected);
 liveToken=new ethers.Contract(info.token,TOKEN_ABI,readProvider);
 liveTokenDecimals=Number(await liveToken.decimals());liveTokenSymbol=await liveToken.symbol();
 const modules=cfg.seasonContracts?.[String(selected)]||{};
 liveRanking=modules.rankingEngine&&ethers.isAddress(modules.rankingEngine)&&modules.rankingEngine.toLowerCase()!==zero.toLowerCase()?new ethers.Contract(modules.rankingEngine,RANK_ABI,readProvider):null;
 liveCombat=modules.combatEngine&&ethers.isAddress(modules.combatEngine)&&modules.combatEngine.toLowerCase()!==zero.toLowerCase()?new ethers.Contract(modules.combatEngine,COMBAT_ABI,readProvider):null;
 lastAttackBlock=0;attackFeedItems=[];renderAttackFeed();
 await refreshPublicLiveViews();
}
async function refreshPublicRanking(signal){
 const currentRanking=liveRanking;
 if(!currentRanking){if(!signal?.aborted)setText("rankingLiveStatus","LIVE · esperando contratos");return}
 const [finalized,finalizationStarted]=await Promise.all([currentRanking.finalized(),currentRanking.finalizationStarted()]);
 if(signal?.aborted)return;
 let accounts=[],scores=[];
 if(finalizationStarted&&!finalized){
  $("rankingList").innerHTML='<div class="empty">El ranking quedó congelado y se está consolidando por lotes. Las posiciones finales aparecerán cuando termine el proceso.</div>';
  setText("rankingLiveStatus","CIERRE · procesando");
  return;
 }
 if(finalized){
  const count=Number(await currentRanking.winnerCount());
  if(signal?.aborted)return;
  for(let offset=0;offset<count;offset+=100){
   const end=Math.min(count,offset+100);
   const batch=await Promise.all(Array.from({length:end-offset},(_,j)=>currentRanking.winnerAt(offset+j)));
   if(signal?.aborted)return;
   for(const winner of batch){accounts.push(winner.account);scores.push(winner.score);}
  }
 }else{
  const live=await currentRanking.topEntries(30);
  if(signal?.aborted)return;
  accounts=live.accounts;scores=live.entryScores;
 }
 if(signal?.aborted)return;
 const rows=rankingRowsHtml(accounts,scores,liveTokenDecimals);
 $("rankingList").innerHTML=rows.length?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Saldo elegible</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(finalized?"Clasificación final · ":"Top 30 actualizado en vivo · ")+"Consulta pública on-chain · "+new Date().toLocaleTimeString("es-AR")+'</div>':'<div class="empty">Todavía no hay puntuaciones elegibles. El ranking se actualizará automáticamente.</div>';
 setText("rankingLiveStatus","LIVE · "+new Date().toLocaleTimeString("es-AR"));
}

async function pollAttackEvents(signal){
 if(!liveCombat||!readProvider){if(!signal?.aborted)setText("attackFeedStatus","Esperando contratos públicos");return}
 const currentCombat=liveCombat,currentProvider=readProvider;
 const latest=await currentProvider.getBlockNumber();
 if(signal?.aborted)return;
 const key="wc-attacks-"+liveSeasonId+"-"+currentCombat.target.toLowerCase();
 let cursorStart=lastAttackBlock;
 if(!cursorStart){
  const saved=Number(window.sessionStorage.getItem(key)||0);
  const start=Number(cfg.combatDeploymentBlock||cfg.deploymentBlock||0);
  cursorStart=saved||(start>0?start-1:Math.max(0,latest-5000));
 }
 const from=cursorStart+1,newItems=[];
 if(from<=latest){
  const filter=currentCombat.filters.AttackResolved();
  for(let cursor=from;cursor<=latest;cursor+=1000){
   const to=Math.min(latest,cursor+999);
   const logs=await currentCombat.queryFilter(filter,cursor,to);
   if(signal?.aborted)return;
   for(const entry of logs){
    const a=entry.args;
    newItems.push({attacker:String(a.attacker),defender:String(a.defender),stolen:BigInt(a.stolenAmount),blockNumber:entry.blockNumber,txHash:entry.transactionHash});
   }
  }
  if(signal?.aborted)return;
  attackFeedItems.unshift(...newItems);
  lastAttackBlock=latest;
  window.sessionStorage.setItem(key,String(latest));
  attackFeedItems=attackFeedItems.slice(0,30);renderAttackFeed();
 }
 if(!signal?.aborted)setText("attackFeedStatus","LIVE · bloque "+latest);
}


function renderAttackFeed(){
 const host=$("attackFeedList");host.replaceChildren();
 if(!attackFeedItems.length){const empty=document.createElement("div");empty.className="feedEmpty";empty.textContent=liveCombat?"Todavía no hay ataques confirmados en esta temporada.":"Vista previa: el feed se conectará a eventos reales al configurar los contratos.";host.appendChild(empty);return}
 for(const item of attackFeedItems){
  const row=document.createElement("div");row.className="feedItem "+(item.stolen>0n?"success":"fail");
  const line=document.createElement("div");
  line.textContent=item.attacker+" atacó a "+item.defender+(item.stolen>0n?" y robó "+fmtExact(item.stolen,liveTokenDecimals)+" "+liveTokenSymbol:" y falló.");
  const time=document.createElement("span");time.className="feedTime";time.textContent="Bloque "+item.blockNumber+" · "+item.txHash.slice(0,10)+"…";
  row.append(line,time);host.appendChild(row);
 }
}
async function refreshPublicLiveViews(){
 if(!readProvider)return {complete:false,skipped:true};
 if(refreshAllInFlight||landPurchaseInFlight||avatarPurchaseInFlight)return {complete:false,skipped:true};
 const outcome=await refreshCoordinator.runMany({
  "ranking público":signal=>refreshPublicRanking(signal),
  "feed de ataques":signal=>pollAttackEvents(signal)
 });
 for(const item of outcome.results){
  if(item.status==="rejected"){
   const e=item.reason||{};
   log("Error "+item.key+": "+(e.shortMessage||e.info?.error?.message||e.error?.message||e.message||String(e)));
  }
 }
 if(!outcome.complete)log("Actualización parcial: las secciones que fallaron volverán a intentarlo sin bloquear las demás.");
 return outcome;
}
async function refreshLiveViews(){
 if(refreshAllInFlight||landPurchaseInFlight||avatarPurchaseInFlight)return {complete:false,skipped:true};
 if(liveRanking||liveCombat)return refreshPublicLiveViews();
 if(wallet&&manager){
  const outcome=await refreshCoordinator.runMany({
   "ranking personal":()=>refreshRanking(),
   "feed de ataques":()=>pollAttackEvents()
  });
  if(!outcome.complete)log("Actualización parcial de datos personales; se reintentará automáticamente.");
  return outcome;
 }
 return {complete:false,skipped:true};
}

async function finalizeSeason(){
 try{
  if(!vault)throw Error("PrizeVault no configurado.");
  log("Procesando un lote del cierre y reparto de premios…");
  const tx=await vault.finalizeSeason(seasonId);await tx.wait();
  const [rankingDone,vaultDone]=await Promise.all([ranking.finalized(),vault.seasonFinalized(seasonId)]);
  log(vaultDone?"Ranking y premios finalizados on-chain.":rankingDone?"Ranking cerrado. El reparto de premios continúa por lotes; volvé a procesar para avanzar.":"Cierre del ranking parcial confirmado; volvé a procesar para continuar.");
  await refreshAll();
 }catch(e){log(e.shortMessage||e.message||"No se pudo avanzar la finalización.");}
}

async function claimPrize(){
 try{await(await vault.claimPrize(seasonId)).wait();log("Premio WLD reclamado.");await refreshAll()}catch(e){log(e.shortMessage||e.message||"No se pudo reclamar el premio.");}
}


/* Globe renderer: 18,000 parcels on a six-face spherified cube. */
