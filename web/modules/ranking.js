async function fetchExternalRanking(targetSeason,signal){
 if(!cfg.rankingApiUrl)throw Error("El indexador externo no está configurado.");
 const base=cfg.rankingApiUrl.replace(/\/$/,"");
 const response=await fetch(base+"/api/seasons/"+targetSeason+"/ranking",{headers:{"accept":"application/json"},signal});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||"El indexador no pudo responder.");
 return data;
}

async function refreshMerkleRanking(signal,sessionEpoch,requestedWallet,currentToken,currentProvider,currentVault){
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 try{
  const [snapshot,balance,block,pool,claimed,finalized,rootPublished]=await Promise.all([
   fetchExternalRanking(seasonId,signal),
   currentToken.rankingScoreOf(requestedWallet),
   currentProvider.getBlock("latest"),
   currentVault?currentVault.prizePool(seasonId):0n,
   currentVault?currentVault.prizeClaimed(seasonId,requestedWallet):false,
   currentVault?currentVault.seasonFinalized(seasonId):false,
   currentVault?currentVault.rootPublished(seasonId):false
  ]);
  if(!isCurrent())return;
  const entry=snapshot.entries.find(row=>row.account.toLowerCase()===requestedWallet.toLowerCase());
  const hasAllocation=!!entry&&entry.amount!==undefined;
  const score=entry?(entry.score6!==undefined?BigInt(entry.score6):BigInt(entry.score)/1000000000000n):balance/1000000000000n;
  setText("myScore",fmt(score,6));
  setText("rankingState",finalized?"Finalizado":rootPublished?"Raíz publicada · revisión interna":"En curso · indexador externo");
  setText("rankingLiveStatus",snapshot.mode==="merkle-final"?"MERKLE · "+snapshot.root.slice(0,10)+"…":"LIVE · bloque #"+snapshot.snapshotBlock);
  setText("prizePool",fmt(pool,18)+" WLD");
  setText("myPrize",hasAllocation?fmt(BigInt(entry.amount),18)+" WLD":"0 WLD");
  // Prize finality is an administrator-only action after the three internal audit checks.
  setDisabled("finalizeBtn",true);
  const finalizeButton=$("finalizeBtn");if(finalizeButton)finalizeButton.textContent="Revisión administrativa de premios";
  setDisabled("claimPrizeBtn",!finalized||!hasAllocation||claimed);
  notice("prizeNotice",claimed?"Tu premio ya fue reclamado.":hasAllocation&&finalized?"Tu premio está disponible para reclamar.":hasAllocation?"Tu asignación está publicada; espera la finalización tras el período de revisión.":finalized?"No tenés una asignación de premio en esta temporada.":"La clasificación se calcula fuera de la blockchain y se verifica con la raíz Merkle al cerrar la temporada.",hasAllocation?"good":"");
  const rows=rankingRowsHtml(snapshot.entries.map(row=>row.account),snapshot.entries.map(row=>row.score6!==undefined?BigInt(row.score6):BigInt(row.score)/1000000000000n),6);
  $("rankingList").innerHTML=rows.length
   ?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Puntuación</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(snapshot.mode==="merkle-final"?"Ranking final · raíz Merkle verificada · ":"Ranking actualizado por indexador · ")+"Bloque #"+snapshot.snapshotBlock+'</div>'
   :'<div class="empty">Todavía no hay puntuaciones elegibles.</div>';
 }catch(error){
  if(isCurrent()){
   setText("rankingState","Indexador no disponible");
   setText("rankingLiveStatus","SIN DATOS · reintentaremos");
   notice("prizeNotice",error.message||"No se pudo consultar el indexador externo.","warn");
  }
 }
}

async function refreshRanking(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentRanking=ranking,currentToken=token,currentProvider=provider,currentVault=vault,currentSeason=season;
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 if(cfg.rankingApiUrl){await refreshMerkleRanking(signal,sessionEpoch,requestedWallet,currentToken,currentProvider,currentVault);return}
 if(!cfg.rankingApiUrl){
  const balance=await currentToken.rankingScoreOf(requestedWallet);
  if(!isCurrent())return;
  setText("myScore",fmt(balance/1000000000000n,6));
  setText("rankingState","Indexador externo pendiente");
  setText("rankingLiveStatus","SIN INDEXADOR · configurar rankingApiUrl");
  setDisabled("claimPrizeBtn",true);setDisabled("finalizeBtn",true);
  notice("prizeNotice","La clasificación oficial y los premios requieren el indexador externo Merkle.","warn");
  $("rankingList").innerHTML='<div class="empty">La clasificación oficial se publica mediante el indexador externo y la raíz Merkle. El ranking on-chain alternativo no se utiliza para ordenar ni distribuir premios.</div>';
  return
 }
 const [rankingFinalized,finalizationStarted]=await Promise.all([currentRanking.finalized(),currentRanking.finalizationStarted()]);
 if(!isCurrent())return;
 const [score,block,seasonFinalized]=await Promise.all([currentRanking.scores(requestedWallet),currentProvider.getBlock("latest"),currentVault?currentVault.seasonFinalized(seasonId):false]);
 if(!isCurrent())return;
 const closed=Number(block.timestamp)>=Number(currentSeason.endTime);
 setText("myScore",fmt(score/1000000000000n,6));
 setText("rankingState",seasonFinalized?"Finalizado":rankingFinalized?"Reparto de premios en curso":closed?"Cierre del ranking por lotes":"En curso");
 setText("rankingLiveStatus","LIVE · "+new Date().toLocaleTimeString("es-AR"));
 if(currentVault){
  const [pool,claimed,rootPublished,publishedAt,reviewPeriod]=await Promise.all([
   currentVault.prizePool(seasonId),currentVault.prizeClaimed(seasonId,requestedWallet),
   currentVault.rootPublished(seasonId),currentVault.publishedAt(seasonId),currentVault.ROOT_REVIEW_PERIOD()
  ]);
  if(!isCurrent())return;
  setText("prizePool",fmt(pool,18)+" WLD");
  setText("myPrize","Consultar asignación Merkle");
  const canFinalize=rootPublished&&!seasonFinalized&&BigInt(block.timestamp)>=BigInt(publishedAt)+BigInt(reviewPeriod);
  setDisabled("claimPrizeBtn",true);
  setDisabled("finalizeBtn",!canFinalize);
  $("finalizeBtn").textContent="Finalizar premios Merkle";
  notice("prizeNotice",claimed?"Tu premio ya fue reclamado.":seasonFinalized?"El ranking está finalizado. Configurá el indexador para consultar tu asignación y reclamar con prueba Merkle.":rootPublished?"La raíz está publicada y en revisión.":"El ranking final y los premios requieren el indexador externo.","good");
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
  const live=await currentRanking.topEntries(100);
  if(!isCurrent())return;
  accounts=live.accounts;scores=live.entryScores;
 }
 if(!isCurrent())return;
 const rows=rankingRowsHtml(accounts,scores.map(value=>BigInt(value)/1000000000000n),6);
 $("rankingList").innerHTML=rows.length?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Puntuación</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(rankingFinalized?"Clasificación final · ":"Top 100 actualizado en vivo · ")+"Consulta on-chain · "+new Date().toLocaleTimeString("es-AR")+'</div>':'<div class="empty">Todavía no hay puntuaciones elegibles. El ranking se actualizará automáticamente.</div>';
}

async function refreshPublicRanking(signal){
 if(cfg.rankingApiUrl){
  try{
   const snapshot=await fetchExternalRanking(liveSeasonId,signal);
   if(signal?.aborted)return;
   const rows=rankingRowsHtml(snapshot.entries.map(row=>row.account),snapshot.entries.map(row=>row.score6!==undefined?BigInt(row.score6):BigInt(row.score)/1000000000000n),6);
   $("rankingList").innerHTML=rows.length?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Puntuación</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(snapshot.mode==="merkle-final"?"Clasificación final · raíz Merkle":"Ranking externo en vivo")+" · bloque #"+snapshot.snapshotBlock+'</div>':'<div class="empty">Todavía no hay puntuaciones elegibles.</div>';
   setText("rankingLiveStatus",snapshot.mode==="merkle-final"?"MERKLE · "+snapshot.root.slice(0,10)+"…":"LIVE · indexador externo");
  }catch(error){if(!signal?.aborted)setText("rankingLiveStatus","SIN DATOS · "+(error.message||"indexador no disponible"))}
  return;
 }
 if(!signal?.aborted){
  $("rankingList").innerHTML='<div class="empty">La clasificación oficial se publica mediante el indexador externo Merkle. El ranking on-chain alternativo no es una fuente válida de posiciones ni premios.</div>';
  setText("rankingLiveStatus","SIN INDEXADOR · configurar rankingApiUrl");
 }
 return;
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
  const live=await currentRanking.topEntries(100);
  if(signal?.aborted)return;
  accounts=live.accounts;scores=live.entryScores;
 }
 if(signal?.aborted)return;
 const rows=rankingRowsHtml(accounts,scores.map(value=>BigInt(value)/1000000000000n),6);
 $("rankingList").innerHTML=rows.length?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Puntuación</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(finalized?"Clasificación final · ":"Top 100 actualizado en vivo · ")+"Consulta pública on-chain · "+new Date().toLocaleTimeString("es-AR")+'</div>':'<div class="empty">Todavía no hay puntuaciones elegibles. El ranking se actualizará automáticamente.</div>';
 setText("rankingLiveStatus","LIVE · "+new Date().toLocaleTimeString("es-AR"));
}
