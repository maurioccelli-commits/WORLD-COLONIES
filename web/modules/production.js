let productionClaimInFlight=false;

async function productionClaimAvailability(signal){
 const currentProduction=production,currentManager=manager,currentLand=land,requestedWallet=wallet;
 if(!currentProduction||!currentManager||!currentLand||!requestedWallet||ownedIds.length===0)return {allowed:false,reason:"No hay parcelas o contratos conectados.",eligibleIds:[]};
 const [phase,block]=await Promise.all([
  currentManager.currentSeasonPhase(seasonId),
  (readProvider||provider).getBlock("latest")
 ]);
 if(signal?.aborted)return {allowed:false,reason:"",eligibleIds:[]};
 if(Number(phase)===3)return {allowed:false,reason:"Los reclamos están bloqueados durante la guerra total.",eligibleIds:[]};
 if(Number(phase)===4)return {allowed:false,reason:"La temporada terminó; la producción se liquida mediante el cierre.",eligibleIds:[]};
 if(Number(phase)!==1&&Number(phase)!==2)return {allowed:false,reason:"La temporada todavía no comenzó.",eligibleIds:[]};
 const now=BigInt(block.timestamp),interval=BigInt(await currentProduction.CLAIM_INTERVAL());
 const eligibleIds=[];
 let earliestNextClaimAt=null;
 for(let i=0;i<ownedIds.length;i+=50){
  const batch=ownedIds.slice(i,i+50);
  const states=await Promise.all(batch.map(async id=>{
   const [lastClaim,mintedAt]=await Promise.all([
    currentProduction.lastClaimAt(id),
    currentLand.mintedAt(id)
   ]);
   const previous=BigInt(lastClaim);
   const next=(previous===0n?BigInt(mintedAt):previous)+interval;
   return {id,next};
  }));
  if(signal?.aborted)return {allowed:false,reason:"",eligibleIds:[]};
  for(const state of states){
   if(now>=state.next)eligibleIds.push(state.id);
   else if(earliestNextClaimAt===null||state.next<earliestNextClaimAt)earliestNextClaimAt=state.next;
  }
 }
 if(eligibleIds.length===0){
  const wait=earliestNextClaimAt===null?0:Number(earliestNextClaimAt-now);
  return {allowed:false,reason:wait>0?"Próximo reclamo disponible en "+timeString(wait)+".":"No hay parcelas elegibles para reclamar.",eligibleIds:[]};
 }
 return {allowed:true,reason:"Hay "+eligibleIds.length+" parcelas con cooldown cumplido. Se reclamarán en lotes de hasta 100.",eligibleIds};
}

async function refreshProductionClaimButton(signal){
 const button=$("claimAllBtn");
 if(!button)return;
 if(!production||!wallet||ownedIds.length===0){
  button.disabled=true;setText("claimAllStatus","Conectá tu billetera y adquirí una parcela.");
  return;
 }
 try{
  const status=await productionClaimAvailability(signal);
  if(signal?.aborted)return;
  button.disabled=!status.allowed||productionClaimInFlight;
  setText("claimAllStatus",status.reason);
 }catch(error){
  button.disabled=true;setText("claimAllStatus",error.shortMessage||error.message||String(error));
 }
}

async function claimAllProduction(){
 if(productionClaimInFlight)return;
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProduction=production,currentToken=token;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 productionClaimInFlight=true;setDisabled("claimAllBtn",true);
 let confirmedBatches=0,totalClaimed=0n,totalParcels=0;
 try{
  if(!currentProduction||!currentToken)throw Error("ProductionEngine o SeasonToken no configurado.");
  const availability=await productionClaimAvailability();
  if(!availability.allowed)throw Error(availability.reason);
  const eligibleIds=availability.eligibleIds;
  const claimableIds=[];
  for(let i=0;i<eligibleIds.length;i+=50){
   const batch=eligibleIds.slice(i,i+50);
   const pending=await Promise.all(batch.map(id=>currentProduction.pendingProduction(id)));
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
   for(let j=0;j<batch.length;j++){
    const amount=BigInt(pending[j].amount??pending[j][1]??0n);
    if(amount>0n)claimableIds.push(batch[j]);
   }
  }
  if(claimableIds.length===0)throw Error("Todavía no hay producción para reclamar en las parcelas elegibles.");
  const totalBatches=Math.ceil(claimableIds.length/100);
  log("Preparando el reclamo de "+claimableIds.length+" parcelas elegibles en "+totalBatches+" lote(s) de hasta 100. Cada lote requiere confirmar una transacción.");
  for(let offset=0;offset<claimableIds.length;offset+=100){
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
   const batch=claimableIds.slice(offset,offset+100);
   const before=await currentToken.balanceOf(requestedWallet);
   const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentProduction,"claimBatch",[batch],provider);
   const receipt=result.receipt;
   if(Number(receipt.status)!==1)throw Object.assign(new Error("El lote "+(confirmedBatches+1)+" de "+totalBatches+" fue revertido."),{receipt});
   let claimed=null;
   for(const entry of receipt.logs||[]){
    try{
     const parsed=currentProduction.interface.parseLog(entry);
     if(entry.address.toLowerCase()===currentProduction.target.toLowerCase()&&parsed&&parsed.name==="ProductionClaimed"&&parsed.args.owner.toLowerCase()===requestedWallet.toLowerCase()){claimed=parsed.args;break}
    }catch{}
   }
   if(!claimed||BigInt(claimed.tokensMinted)===0n)throw Object.assign(new Error("La transacción se confirmó, pero no se encontró el evento ProductionClaimed esperado."),{code:"CLAIM_EVENT_MISSING",transactionHash:result.transactionHash});
   const after=await currentToken.balanceOf(requestedWallet);
   if(after-before!==BigInt(claimed.tokensMinted))throw Object.assign(new Error("El saldo CLY acreditado no coincide con el evento del lote."),{code:"CLAIM_BALANCE_MISMATCH",transactionHash:result.transactionHash});
   confirmedBatches++;
   totalClaimed+=BigInt(claimed.tokensMinted);
   totalParcels+=claimed.landIds.length;
   if(isCurrent())log("Lote "+confirmedBatches+"/"+totalBatches+" confirmado: "+claimed.landIds.length+" parcelas · "+result.transactionHash);
  }
  if(isCurrent())notice("productionClaimNotice","Producción reclamada y acreditada: "+fmtExact(totalClaimed,tokenDecimals)+" "+tokenSymbol+" de "+totalParcels+" parcelas. Queda protegida frente a ataques.","good");
 }catch(error){
  if(isCurrent()){
   const message=error.shortMessage||error.message||String(error);
   if(confirmedBatches>0)notice("productionClaimNotice","Se confirmaron "+confirmedBatches+" lote(s), con "+totalParcels+" parcelas reclamadas. El proceso se detuvo: "+message,"warn");
   else notice("productionClaimNotice",message,"warn");
   log("Reclamo de producción: "+message);
  }
 }finally{
  productionClaimInFlight=false;
  if(isCurrent())await refreshProductionClaimButton().catch(()=>{});
 }
 if(confirmedBatches>0&&wallet&&manager)await refreshAll().catch(error=>log("No se pudo actualizar después del reclamo: "+(error.message||String(error))));
}
