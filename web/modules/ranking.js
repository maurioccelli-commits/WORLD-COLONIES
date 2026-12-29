async function fetchExternalRanking(targetSeason,signal){
 if(!cfg.rankingApiUrl)throw Error("El indexador externo no está configurado.");
 const base=cfg.rankingApiUrl.replace(/\/$/,"");
 const response=await fetch(base+"/api/seasons/"+targetSeason+"/ranking",{headers:{"accept":"application/json"},signal});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||"El indexador no pudo responder.");
 return data;
}

async function refreshRanking(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentToken=token,currentProvider=provider,currentVault=vault;
 const isCurrent=()=>!signal?.aborted&&sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 if(!requestedWallet||!currentToken||!currentProvider)return;
 try{
  const [balance,block,pool,claimed,finalized,rootPublished]=await Promise.all([
   currentToken.rankingScoreOf(requestedWallet),
   currentProvider.getBlock("latest"),
   currentVault?currentVault.prizePool(seasonId):0n,
   currentVault?currentVault.prizeClaimed(seasonId,requestedWallet):false,
   currentVault?currentVault.seasonFinalized(seasonId):false,
   currentVault?currentVault.rootPublished(seasonId):false
  ]);
  if(!isCurrent())return;
  setText("myScore",fmt(balance/1000000000000n,6));
  setText("prizePool",fmt(pool,18)+" WLD");
  setText("myPrize","Consultar asignación Merkle");
  if(!cfg.rankingApiUrl){
   setText("rankingState","Indexador externo pendiente");
   setText("rankingLiveStatus","SIN INDEXADOR · configurar rankingApiUrl");
   $("rankingList").innerHTML='<div class="empty">El ranking y las asignaciones finales se obtienen del indexador externo. No existe un ranking de premios alternativo on-chain.</div>';
   setDisabled("claimPrizeBtn",true);setDisabled("finalizeBtn",true);
   notice("prizeNotice","El indexador externo todavía no está configurado.","warn");
   return;
  }
  const snapshot=await fetchExternalRanking(seasonId,signal);
  if(!isCurrent())return;
  const entry=snapshot.entries.find(row=>row.account.toLowerCase()===requestedWallet.toLowerCase());
  const hasAllocation=!!entry&&entry.amount!==undefined;
  const score=entry?(entry.score6!==undefined?BigInt(entry.score6):BigInt(entry.score)/1000000000000n):balance/1000000000000n;
  setText("myScore",fmt(score,6));
  setText("rankingState",finalized?"Finalizado":rootPublished?"Raíz publicada · revisión pública":"En curso · indexador externo");
  setText("rankingLiveStatus",snapshot.mode==="merkle-final"?"MERKLE · "+snapshot.root.slice(0,10)+"…":"LIVE · bloque #"+snapshot.snapshotBlock);
  setText("myPrize",hasAllocation?fmt(BigInt(entry.amount),18)+" WLD":"0 WLD");
  const [publishedAt,reviewPeriod]=currentVault?await Promise.all([currentVault.publishedAt(seasonId),currentVault.ROOT_REVIEW_PERIOD()]):[0n,0n];
  const canFinalize=!!currentVault&&rootPublished&&!finalized&&BigInt(block.timestamp)>=BigInt(publishedAt)+BigInt(reviewPeriod);
  setDisabled("finalizeBtn",!canFinalize);
  setDisabled("claimPrizeBtn",!finalized||!hasAllocation||claimed);
  notice("prizeNotice",claimed?"Tu premio ya fue reclamado.":hasAllocation&&finalized?"Tu premio está disponible para reclamar.":hasAllocation?"Tu asignación está publicada; espera la finalización tras el período de revisión.":finalized?"No tenés una asignación de premio en esta temporada.":"La clasificación se calcula fuera de la blockchain y se verifica con la raíz Merkle al cerrar la temporada.",hasAllocation?"good":"");
  const rows=rankingRowsHtml(snapshot.entries.slice(0,100).map(row=>row.account),snapshot.entries.slice(0,100).map(row=>row.score6!==undefined?BigInt(row.score6):BigInt(row.score)/1000000000000n),6);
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

async function refreshPublicRanking(signal){
 if(!cfg.rankingApiUrl){
  if(!signal?.aborted){
   setText("rankingLiveStatus","SIN INDEXADOR · configurar rankingApiUrl");
   $("rankingList").innerHTML='<div class="empty">El ranking se calcula mediante el indexador externo. Todavía no está configurado.</div>';
  }
  return;
 }
 try{
  const snapshot=await fetchExternalRanking(liveSeasonId,signal);
  if(signal?.aborted)return;
  const entries=snapshot.entries.slice(0,100);
  const rows=rankingRowsHtml(entries.map(row=>row.account),entries.map(row=>row.score6!==undefined?BigInt(row.score6):BigInt(row.score)/1000000000000n),6);
  $("rankingList").innerHTML=rows.length
   ?'<table class="table"><thead><tr><th>#</th><th>Wallet</th><th>Puntuación</th></tr></thead><tbody>'+rows+'</tbody></table><div class="small muted" style="margin-top:8px">'+(snapshot.mode==="merkle-final"?"Clasificación final · raíz Merkle":"Ranking externo en vivo")+" · bloque #"+snapshot.snapshotBlock+'</div>'
   :'<div class="empty">Todavía no hay puntuaciones elegibles.</div>';
  setText("rankingLiveStatus",snapshot.mode==="merkle-final"?"MERKLE · "+snapshot.root.slice(0,10)+"…":"LIVE · indexador externo");
 }catch(error){
  if(!signal?.aborted)setText("rankingLiveStatus","SIN DATOS · "+(error.message||"indexador no disponible"));
 }
}
