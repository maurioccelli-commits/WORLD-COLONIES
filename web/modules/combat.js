let combatActionInFlight=false;

function combatPhaseEnabled(phase){return Number(phase)===2||Number(phase)===3;}

function combatAttackAvailability(used,avatarCount){
 const usedCount=BigInt(used),capacity=BigInt(avatarCount);
 return {used:usedCount,capacity,remaining:capacity>usedCount?capacity-usedCount:0n,exhausted:usedCount>=capacity};
}

function attackPercentForTokens(tokens){
 const thresholds=[[6400,100],[3200,90],[1600,80],[800,70],[400,60],[200,50],[100,40],[50,30],[25,20],[12.5,10]];
 const amount=Number(ethers.formatUnits(tokens,tokenDecimals));
 for(const [minimum,percent] of thresholds)if(amount>=minimum)return percent;
 return 0;
}

async function refreshCombat(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentCombat=combat,currentToken=token,currentAvatarNFT=avatarNFT,currentManager=manager;
 if(!currentCombat){
  const balance=currentToken&&requestedWallet?await currentToken.balanceOf(requestedWallet):0n;
  if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  if($("attackBtn"))$("attackBtn").disabled=true;
  setText("attacksUsed","—");setText("attacksLeft","—");setText("attackPower",fmt(balance,tokenDecimals));
  setText("attackReserved","No se bloquean");setText("defenseReserved","Automática");setText("defenseLands",String(ownedIds.length));
  setDisabled("assignAttackBtn",true);setDisabled("setDefenseBtn",true);return;
 }
 const [used,playerWindow,currentWindow,reserves,avatarCount,phase]=await Promise.all([
  currentCombat.attacksUsedInWindow(requestedWallet),
  currentCombat.attackWindowOf(requestedWallet),
  currentCombat.currentAttackWindow(requestedWallet),
  currentCombat.combatReservesOf(requestedWallet),
  currentAvatarNFT?currentAvatarNFT.avatarCountOf(requestedWallet):0n,
  currentManager.currentSeasonPhase(seasonId)
 ]);
 if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const effectiveUsed=BigInt(playerWindow)===BigInt(currentWindow)?BigInt(used):0n;
 const attackAvailability=combatAttackAvailability(effectiveUsed,avatarCount);
 const perAvatar=avatarCount>0n?BigInt(reserves.freeBalance)/BigInt(avatarCount):0n;
 const attackPercent=attackPercentForTokens(perAvatar);
 setText("attacksUsed",String(attackAvailability.used)+" / "+String(attackAvailability.capacity));
 setText("attacksLeft",String(attackAvailability.remaining));
 setText("attackPower",fmt(perAvatar,tokenDecimals)+" CLY / avatar · "+attackPercent+"%");
 setText("attackReserved","No se bloquean");setText("defenseReserved","Automática");setText("defenseLands",String(ownedIds.length));
 const active=combatPhaseEnabled(phase);
 setDisabled("assignAttackBtn",true);setDisabled("setDefenseBtn",true);
 if($("attackBtn"))$("attackBtn").disabled=combatActionInFlight||attackAvailability.exhausted||!active||attackPercent===0;
}
async function pollAttackEvents(signal){
 if(!liveCombat||!readProvider){if(!signal?.aborted)setText("attackFeedStatus","Esperando contratos públicos");return}
 const currentCombat=liveCombat,currentProvider=readProvider;
 const latest=await currentProvider.getBlockNumber();
 if(signal?.aborted)return;
 const key="wc-attacks-"+liveSeasonId+"-"+currentCombat.target.toLowerCase();
 let cursorStart=lastAttackBlock;
 if(!cursorStart){
  const saved=Number(window.sessionStorage.getItem(key)||0);
  const start=Number(cfg.combatDeploymentBlock||cfg.deploymentBlock||0);
  cursorStart=saved||(start>0?start-1:Math.max(0,latest-5000));
 }
 const from=cursorStart+1,newItems=[];
 if(from<=latest){
  const filter=currentCombat.filters.AttackResolved();
  for(let cursor=from;cursor<=latest;cursor+=1000){
   const to=Math.min(latest,cursor+999);
   const logs=await currentCombat.queryFilter(filter,cursor,to);
   if(signal?.aborted)return;
   for(const entry of logs){
    const a=entry.args;
    newItems.push({attacker:String(a.attacker),defender:String(a.defender),stolen:BigInt(a.stolenAmount),blockNumber:entry.blockNumber,txHash:entry.transactionHash});
   }
  }
  if(signal?.aborted)return;
  attackFeedItems.unshift(...newItems);
  lastAttackBlock=latest;
  window.sessionStorage.setItem(key,String(latest));
  attackFeedItems=attackFeedItems.slice(0,30);renderAttackFeed();
 }
 if(!signal?.aborted)setText("attackFeedStatus","LIVE · bloque "+latest);
}

function renderAttackFeed(){
 const host=$("attackFeedList");host.replaceChildren();
 if(!attackFeedItems.length){const empty=document.createElement("div");empty.className="feedEmpty";empty.textContent=liveCombat?"Todavía no hay ataques confirmados en esta temporada.":"Vista previa: el feed se conectará a eventos reales al configurar los contratos.";host.appendChild(empty);return}
 for(const item of attackFeedItems){
  const row=document.createElement("div");row.className="feedItem "+(item.stolen>0n?"success":"fail");
  const line=document.createElement("div");
  line.textContent=item.attacker+" atacó a "+item.defender+(item.stolen>0n?" y robó "+fmtExact(item.stolen,liveTokenDecimals)+" "+liveTokenSymbol:" y falló.");
  const time=document.createElement("span");time.className="feedTime";time.textContent="Bloque "+item.blockNumber+" · "+item.txHash.slice(0,10)+"…";
  row.append(line,time);host.appendChild(row);
 }
}

async function attackLand(){
 if(combatActionInFlight)return;
 if(refreshAllInFlight)refreshAllPending=true;
 combatActionInFlight=true;setDisabled("attackBtn",true);setDisabled("targetAttackBtn",true);
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentCombat=combat;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 let confirmed=false;
 try{
  if(!currentCombat)throw Error("El combate no está habilitado.");
  const targetInput=$("targetLand");
  if(!targetInput)throw Error("Seleccioná una parcela desde el globo para iniciar el ataque.");
  const id=Number(targetInput.value);
  if(!Number.isInteger(id)||id<=0)throw Error("Ingresá un ID de parcela válido.");
  $("targetAttackBtn").style.display="none";
  notice("targetNotice","Ataque enviado. Esperando confirmación de la red…","warn");
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentCombat,"attack",[id],provider);
  const receipt=result.receipt;
  if(Number(receipt.status)!==1)throw Object.assign(new Error("El ataque fue revertido"),{receipt});
  let resolved=null;
  for(const entry of receipt.logs||[]){
   try{const parsed=currentCombat.interface.parseLog(entry);if(parsed&&parsed.name==="AttackResolved"){resolved=parsed.args;break}}catch{}
  }
  if(!resolved)throw Error("La transacción se confirmó, pero no se encontró el resultado del ataque en el evento on-chain.");
  confirmed=true;
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  const stolen=BigInt(resolved.stolenAmount);
  if(stolen>0n)notice("targetNotice","¡Ataque exitoso! Robaste "+fmtExact(stolen,tokenDecimals)+" "+tokenSymbol+".","good");
  else notice("targetNotice","Ataque ejecutado: falló. No se robó producción.","warn");
  log(stolen>0n?"Ataque exitoso · "+fmtExact(stolen,tokenDecimals)+" "+tokenSymbol+" robados.":"Ataque fallido · sin botín.");
 }catch(e){
  if(isCurrent()){
   const message=e.shortMessage||e.reason||e.message||"Ataque rechazado.";
   notice("targetNotice","No se pudo ejecutar el ataque: "+message,"warn");log(message);
  }
 }finally{combatActionInFlight=false;}
 const refreshNeeded=confirmed||refreshAllPending;refreshAllPending=false;
 if(refreshNeeded&&wallet&&manager){
  await refreshAll().catch(e=>log("No se pudo actualizar tras el ataque: "+(e.message||String(e))));
  if(isCurrent())await refreshLiveViews().catch(()=>{});
 }
}

