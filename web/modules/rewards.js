async function finalizeSeason(){
 try{
  if(!vault)throw Error("MerklePrizeVault no configurado.");
  const [published,finalized,publishedAt,reviewPeriod,block]=await Promise.all([
   vault.rootPublished(seasonId),vault.seasonFinalized(seasonId),vault.publishedAt(seasonId),vault.ROOT_REVIEW_PERIOD(),provider.getBlock("latest")
  ]);
  if(!published)throw Error("El indexador todavía no publicó la raíz Merkle de esta temporada.");
  if(finalized){log("La temporada ya está finalizada.");return}
  if(BigInt(block.timestamp)<BigInt(publishedAt)+BigInt(reviewPeriod))throw Error("La raíz Merkle continúa en su período público de revisión.");
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(vault,"finalizeSeason",[seasonId],provider);
  log("Finalidad Merkle confirmada · "+result.transactionHash);
  await refreshAll();
 }catch(e){log(e.shortMessage||e.message||"No se pudo finalizar la temporada.");}
}

async function claimPrize(){
 try{
  if(!cfg.rankingApiUrl)throw Error("El indexador público de ranking todavía no está configurado.");
  const base=cfg.rankingApiUrl.replace(/\\/$/,"");
  const response=await fetch(base+"/api/seasons/"+seasonId+"/proof/"+wallet.toLowerCase(),{headers:{"accept":"application/json"}});
  const allocation=await response.json();
  if(!response.ok)throw Error(allocation.error||"No se pudo recuperar la prueba Merkle del premio.");
  const signature="claimPrize(uint256,uint256,uint256,uint256,bytes32[])";
  const args=[seasonId,BigInt(allocation.score),Number(allocation.rank),BigInt(allocation.amount),allocation.proof];
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(vault,signature,args,provider);
  log("Premio WLD reclamado con prueba Merkle · "+result.transactionHash);
  await refreshAll();
 }catch(e){log(e.shortMessage||e.message||"No se pudo reclamar el premio.");}
}


/* Globe renderer: 18,000 parcels on a six-face spherified cube. */
