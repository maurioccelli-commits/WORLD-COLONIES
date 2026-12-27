let productionClaimInFlight=false;

async function claimAllProduction(){
 if(productionClaimInFlight)return;
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProduction=production;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 productionClaimInFlight=true;setDisabled("claimAllBtn",true);
 let confirmed=false;
 try{
  if(!currentProduction)throw Error("ProductionEngine no configurado.");
  const ready=[];
  for(let i=0;i<ownedIds.length;i+=50){
   const batch=ownedIds.slice(i,i+50);
   const pending=await Promise.all(batch.map(id=>currentProduction.pendingProduction(id)));
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
   for(let j=0;j<batch.length;j++)if(pending[j].amount>0n)ready.push(batch[j]);
  }
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(!ready.length)throw Error("Todavía no hay una hora completa de producción para reclamar.");
  for(let i=0;i<ready.length;i+=50){
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
   const batch=ready.slice(i,i+50);
   log("Reclamando producción de "+batch.length+" parcelas…");
   const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentProduction,"claimProduction",[batch],provider);
   const receipt=result.receipt;
   if(Number(receipt.status)!==1)throw Object.assign(new Error("Reclamo de producción revertido"),{receipt});
   confirmed=true;
  }
  if(isCurrent())log("Producción acreditada como saldo elegible.");
 }catch(e){if(isCurrent())log(e.shortMessage||e.message||"No se pudo reclamar la producción.");}
 finally{
  productionClaimInFlight=false;
  if(isCurrent())setDisabled("claimAllBtn",!production||ownedIds.length===0);
 }
 if((confirmed||refreshAllPending)&&wallet&&manager){
  refreshAllPending=false;
  await refreshAll().catch(e=>log("No se pudo actualizar después del reclamo: "+(e.message||String(e))));
 }
}
