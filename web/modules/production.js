let productionClaimInFlight=false,productionReadyParcelIds=new Set();

function updateSpecificParcelClaimButton(){
 const button=$("claimSingleBtn"),input=$("claimSingleLandId");
 if(button)button.disabled=productionClaimInFlight||!input||!productionReadyParcelIds.has(Number(input.value));
}

async function productionClaimAvailability(signal){
 const currentProduction=production,currentManager=manager,currentLand=land,requestedWallet=wallet;
 if(!currentProduction||!currentManager||!currentLand||!requestedWallet||ownedIds.length===0)return {allowed:false,readyIds:[],reason:"No hay parcelas o contratos conectados."};
 const [interval,phase,block]=await Promise.all([
  currentProduction.CLAIM_INTERVAL(),
  currentManager.currentSeasonPhase(seasonId),
  (readProvider||provider).getBlock("latest")
 ]);
 if(signal?.aborted)return {allowed:false,readyIds:[],reason:""};
 if(Number(phase)===3)return {allowed:false,readyIds:[],reason:"Los reclamos están bloqueados durante la guerra total."};
 if(Number(phase)===4)return {allowed:false,readyIds:[],reason:"La temporada terminó; la producción se liquida mediante el cierre."};
 if(Number(phase)!==1&&Number(phase)!==2)return {allowed:false,readyIds:[],reason:"La temporada todavía no comenzó."};

 const now=BigInt(block.timestamp),cooldown=BigInt(interval),readyIds=[];
 let waitingCount=0,earliestNextClaim=null;
 for(let offset=0;offset<ownedIds.length;offset+=50){
  const batch=ownedIds.slice(offset,offset+50);
  const rows=await Promise.all(batch.map(async id=>{
   const [last,minted]=await Promise.all([
    currentProduction.lastParcelClaimAt(id),
    currentLand.mintedAt(id)
   ]);
   const previous=BigInt(last),next=previous===0n?BigInt(minted)+cooldown:previous+cooldown;
   return {id,next};
  }));
  if(signal?.aborted)return {allowed:false,readyIds:[],reason:""};
  for(const row of rows){
   if(now>=row.next)readyIds.push(row.id);
   else{
    waitingCount++;
    if(earliestNextClaim===null||row.next<earliestNextClaim)earliestNextClaim=row.next;
   }
  }
 }
 if(readyIds.length)return {allowed:true,readyIds,waitingCount,reason:readyIds.length+" parcela(s) cumplieron su cooldown. El contrato acredita las que tengan producción pendiente; podés reclamar todo o elegir un lote de hasta 100."};
 if(waitingCount&&earliestNextClaim!==null)return {allowed:false,readyIds,waitingCount,reason:"Próxima parcela disponible en "+timeString(Number(earliestNextClaim-now))+"."};
 return {allowed:false,readyIds,waitingCount:0,reason:"Todavía no hay producción acumulada para reclamar."};
}

async function refreshProductionClaimButton(signal){
 const allButton=$("claimAllBtn"),batchButton=$("claimBatchBtn"),singleButton=$("claimSingleBtn"),singleInput=$("claimSingleLandId"),singleButtons=document.querySelectorAll(".parcelClaimBtn");
 if(!allButton&&!batchButton)return;
 if(!production||!wallet||ownedIds.length===0){
  if(allButton)allButton.disabled=true;
  if(batchButton)batchButton.disabled=true;
  productionReadyParcelIds=new Set();
  if(singleButton)singleButton.disabled=true;
  singleButtons.forEach(button=>button.disabled=true);
  setText("claimAllStatus","Conectá tu billetera y adquirí una parcela.");
  return;
 }
 try{
  const status=await productionClaimAvailability(signal);
  if(signal?.aborted)return;
  const disabled=!status.allowed||productionClaimInFlight;
  if(allButton)allButton.disabled=disabled;
  if(batchButton)batchButton.disabled=disabled;
  const readySet=new Set(status.readyIds.map(Number));
  productionReadyParcelIds=readySet;
  if(singleButton)singleButton.disabled=disabled||!singleInput||!readySet.has(Number(singleInput.value));
  singleButtons.forEach(button=>button.disabled=disabled||!readySet.has(Number(button.dataset.landId))||button.dataset.claimReady!=="true");
  setText("claimAllStatus",status.reason);
 }catch(error){
  if(allButton)allButton.disabled=true;
  if(batchButton)batchButton.disabled=true;
  productionReadyParcelIds=new Set();
  if(singleButton)singleButton.disabled=true;
  singleButtons.forEach(button=>button.disabled=true);
  setText("claimAllStatus",error.shortMessage||error.message||String(error));
 }
}

async function submitProductionClaim(method,args,label){
 if(productionClaimInFlight)return;
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentProduction=production,currentToken=token;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 productionClaimInFlight=true;
 setDisabled("claimAllBtn",true);setDisabled("claimBatchBtn",true);
 document.querySelectorAll(".parcelClaimBtn").forEach(button=>button.disabled=true);
 let confirmed=false;
 try{
  if(!currentProduction||!currentToken)throw Error("ProductionEngine o SeasonToken no configurado.");
  const before=await currentToken.balanceOf(requestedWallet);
  log("Enviando reclamo de producción "+label+"…");
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentProduction,method,args,provider);
  const receipt=result.receipt;
  if(Number(receipt.status)!==1)throw Object.assign(new Error("El reclamo de producción fue revertido."),{receipt});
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
   log("Reclamo "+label+" confirmado: "+fmtExact(claimed.tokensMinted,tokenDecimals)+" "+tokenSymbol+" de "+claimed.landIds.length+" parcela(s) · "+result.transactionHash);
   notice("productionClaimNotice","Producción reclamada y acreditada para "+claimed.landIds.length+" parcela(s). Lo acreditado en tu billetera queda protegido frente a ataques.","good");
  }
 }catch(error){
  if(isCurrent()){const message=error.shortMessage||error.message||String(error);log("Reclamo de producción: "+message);notice("productionClaimNotice",message,"warn");}
 }finally{
  productionClaimInFlight=false;
  if(isCurrent())await refreshProductionClaimButton().catch(()=>{});
 }
 if(confirmed&&isCurrent())await refreshAll().catch(error=>log("No se pudo actualizar después del reclamo: "+(error.message||String(error))));
}

async function claimAllProduction(){
 if(productionClaimInFlight)return;
 try{
  const status=await productionClaimAvailability();
  if(!status.allowed)throw Error(status.reason);
  await submitProductionClaim("claimProduction",[],"de todas las parcelas disponibles");
 }catch(error){
  const message=error.shortMessage||error.message||String(error);
  log("Reclamo de producción: "+message);notice("productionClaimNotice",message,"warn");
  await refreshProductionClaimButton().catch(()=>{});
 }
}

async function claimProductionBatch(){
 if(productionClaimInFlight)return;
 const input=$("claimBatchQuantity"),quantity=Number(input?.value||50);
 if(!Number.isInteger(quantity)||quantity<1||quantity>100){
  notice("productionClaimNotice","El lote debe incluir entre 1 y 100 parcelas.","warn");return;
 }
 try{
  const status=await productionClaimAvailability();
  if(!status.allowed)throw Error(status.reason);
  const selected=status.readyIds.slice(0,quantity);
  if(!selected.length)throw Error("No hay parcelas disponibles para este lote.");
  await submitProductionClaim("claimProductionBatch",[selected],"por lote ("+selected.length+" parcelas)");
 }catch(error){
  const message=error.shortMessage||error.message||String(error);
  log("Reclamo por lote: "+message);notice("productionClaimNotice",message,"warn");
  await refreshProductionClaimButton().catch(()=>{});
 }
}

async function claimSpecificParcelFromInput(){
 const id=Number($("claimSingleLandId")?.value);
 if(!Number.isInteger(id)||!ownedIds.includes(id)){
  notice("productionClaimNotice","Ingresá el número de una parcela que pertenezca a tu billetera.","warn");return;
 }
 await claimSingleProduction(id);
}

async function claimSingleProduction(landId){
 if(productionClaimInFlight)return;
 const id=Number(landId);
 if(!Number.isInteger(id)||id<1){notice("productionClaimNotice","Número de parcela inválido.","warn");return}
 try{
  const status=await productionClaimAvailability();
  if(!status.allowed||!status.readyIds.includes(id))throw Error("Esta parcela todavía no está habilitada para reclamar.");
  await submitProductionClaim("claimLandProduction",[id],"de la parcela #"+id);
 }catch(error){
  const message=error.shortMessage||error.message||String(error);
  log("Reclamo de parcela #"+id+": "+message);notice("productionClaimNotice",message,"warn");
  await refreshProductionClaimButton().catch(()=>{});
 }
}
