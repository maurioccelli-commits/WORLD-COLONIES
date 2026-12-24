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
