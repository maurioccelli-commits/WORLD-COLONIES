async function claimAllProduction(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProduction=production;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 try{
  if(!currentProduction)throw Error("ProductionEngine no configurado.");
  const ready=[];
  for(let i=0;i<ownedIds.length;i+=50){
   const batch=ownedIds.slice(i,i+50);
   const pending=await Promise.all(batch.map(id=>currentProduction.pendingProduction(id)));
   if(!isCurrent())return;
   for(let j=0;j<batch.length;j++)if(pending[j].amount>0n)ready.push(batch[j]);
  }
  if(!isCurrent())return;
  if(!ready.length)throw Error("Todavía no hay una hora completa de producción para reclamar.");
  for(let i=0;i<ready.length;i+=50){
   if(!isCurrent())return;
   const batch=ready.slice(i,i+50);
   log("Reclamando producción de "+batch.length+" parcelas…");
   const tx=await currentProduction.claimProduction(batch);
   await tx.wait();
  }
  if(!isCurrent())return;
  log("Producción acreditada como saldo elegible.");await refreshAll();
 }catch(e){if(isCurrent())log(e.shortMessage||e.message||"No se pudo reclamar la producción.");}
}
