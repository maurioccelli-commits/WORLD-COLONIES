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
