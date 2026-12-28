let productionClaimInFlight=false;

async function productionClaimAvailability(signal){
 const currentProduction=production,currentManager=manager,currentLand=land,requestedWallet=wallet;
 if(!currentProduction||!currentManager||!currentLand||!requestedWallet||ownedIds.length===0)return {allowed:false,reason:"No hay parcelas o contratos conectados."};
 const [lastClaim,interval,phase,block]=await Promise.all([
  currentProduction.lastGlobalClaimAt(requestedWallet),
  currentProduction.CLAIM_INTERVAL(),
  currentManager.currentSeasonPhase(seasonId),
  (readProvider||provider).getBlock("latest")
 ]);
 if(signal?.aborted)return {allowed:false,reason:""};
 let nextClaimAt=BigInt(lastClaim)+BigInt(interval);
 if(BigInt(lastClaim)===0n){
  const firstLandId=await currentLand.landIdOfOwnerAt(requestedWallet,0);
  nextClaimAt=BigInt(await currentLand.mintedAt(firstLandId))+BigInt(interval);
 }
 const now=BigInt(block.timestamp);
 if(Number(phase)===3)return {allowed:false,reason:"Los reclamos están bloqueados durante la guerra total."};
 if(Number(phase)===4)return {allowed:false,reason:"La temporada terminó; la producción se liquida mediante el cierre."};
 if(Number(phase)!==1&&Number(phase)!==2)return {allowed:false,reason:"La temporada todavía no comenzó."};
 if(now<nextClaimAt)return {allowed:false,reason:"Próximo reclamo global en "+timeString(Number(nextClaimAt-now))+"."};
 return {allowed:true,reason:"Podés reclamar ahora toda la producción pendiente de tus parcelas."};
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
 let confirmed=false;
 try{
  if(!currentProduction||!currentToken)throw Error("ProductionEngine o SeasonToken no configurado.");
  const availability=await productionClaimAvailability();
  if(!availability.allowed)throw Error(availability.reason);
  let expectedPending=0n;
  for(let i=0;i<ownedIds.length;i+=50){
   const batch=ownedIds.slice(i,i+50);
   const pending=await Promise.all(batch.map(id=>currentProduction.pendingProduction(id)));
   if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
   for(const item of pending)expectedPending+=BigInt(item.amount??item[1]??0n);
  }
  if(expectedPending===0n)throw Error("Todavía no hay producción completa para reclamar.");
  const before=await currentToken.balanceOf(requestedWallet);
  log("Enviando un único reclamo global para las "+ownedIds.length+" parcelas…");
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentProduction,"claimProduction",[],provider);
  const receipt=result.receipt;
  if(Number(receipt.status)!==1)throw Object.assign(new Error("El reclamo global de producción fue revertido."),{receipt});
  let claimed=null;
  for(const entry of receipt.logs||[]){
   try{
    const parsed=currentProduction.interface.parseLog(entry);
    if(entry.address.toLowerCase()===currentProduction.target.toLowerCase()&&parsed&&parsed.name==="ProductionClaimed"&&parsed.args.owner.toLowerCase()===requestedWallet.toLowerCase()){claimed=parsed.args;break}
   }catch{}
  }
  if(!claimed||BigInt(claimed.tokensMinted)===0n)throw Object.assign(new Error("La transacción se confirmó, pero no se encontró el evento ProductionClaimed esperado."),{code:"CLAIM_EVENT_MISSING",transactionHash:result.transactionHash});
  const after=await currentToken.balanceOf(requestedWallet);
  if(after-before!==BigInt(claimed.tokensMinted))throw Object.assign(new Error("El saldo CLY acreditado no coincide con el evento de reclamo."),{code:"CLAIM_BALANCE_MISMATCH",transactionHash:result.transactionHash});
  confirmed=true;
  if(isCurrent()){
   log("Reclamo global confirmado: "+fmtExact(claimed.tokensMinted,tokenDecimals)+" "+tokenSymbol+" de "+claimed.landIds.length+" parcelas · "+result.transactionHash);
   notice("productionClaimNotice","Producción de todas tus parcelas reclamada y acreditada. Queda protegida frente a ataques.","good");
  }
 }catch(error){
  if(isCurrent()){const message=error.shortMessage||error.message||String(error);log("Reclamo de producción: "+message);notice("productionClaimNotice",message,"warn");}
 }finally{
  productionClaimInFlight=false;
  if(isCurrent())await refreshProductionClaimButton().catch(()=>{});
 }
 if(confirmed&&wallet&&manager)await refreshAll().catch(error=>log("No se pudo actualizar después del reclamo: "+(error.message||String(error))));
}
