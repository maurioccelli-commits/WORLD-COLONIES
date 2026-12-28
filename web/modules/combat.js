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
 await refreshCombatConsumables(signal).catch(error=>log("Consumibles: "+(error.message||String(error))));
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

async function attackLand(useBoost=false){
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
  notice("targetNotice",useBoost?"Ataque con potenciador enviado. Esperando confirmación…":"Ataque enviado. Esperando confirmación de la red…","warn");
  const method=useBoost?"attackWithBoost":"attack";
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentCombat,method,[id],provider);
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
 }finally{combatActionInFlight=false;await refreshCombatConsumables().catch(()=>{});const selected=typeof globeState!=="undefined"?Number(globeState.selected||0):0;if(selected&&typeof selectGlobeLand==="function")await selectGlobeLand(selected).catch(()=>{});}
 const refreshNeeded=confirmed||refreshAllPending;refreshAllPending=false;
 if(refreshNeeded&&wallet&&manager){
  await refreshAll().catch(e=>log("No se pudo actualizar tras el ataque: "+(e.message||String(e))));
  if(isCurrent())await refreshLiveViews().catch(()=>{});
 }
}



async function refreshCombatConsumables(signal){
 const current=combatConsumables,requestedWallet=wallet,sessionEpoch=walletSessionEpoch;
 if(!current||!requestedWallet){
  setText("shieldInventory","—");setText("boostInventory","—");
  setDisabled("buyShieldsBtn",true);setDisabled("buyBoostsBtn",true);
  setDisabled("targetShieldBtn",true);setDisabled("targetAttackBoostBtn",true);
  return;
 }
 const [shields,boosts,shieldPrice,boostPrice]=await Promise.all([current.shieldBalanceOf(requestedWallet),current.attackBoostBalanceOf(requestedWallet),current.SHIELD_PRICE(),current.ATTACK_BOOST_PRICE()]);
 if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 setText("shieldInventory",String(shields));
 setText("boostInventory",String(boosts));
 setText("shieldPriceLabel",fmt(shieldPrice,18,2)+" WLD");
 setText("boostPriceLabel",fmt(boostPrice,18,2)+" WLD · provisional");
 setDisabled("buyShieldsBtn",!wld||!wallet||window.WC_WORLD_APP_BATCH_READY!==true);
 setDisabled("buyBoostsBtn",!wld||!wallet||window.WC_WORLD_APP_BATCH_READY!==true);
 if(window.WC_WORLD_APP_BATCH_READY!==true)notice("consumablesNotice","La compra atómica de consumibles se habilitará después de validar el flujo en World App/MiniKit.","warn");
 const selected=typeof globeState!=="undefined"?Number(globeState.selected||0):0;
 if(selected&&land){
  try{
   const [owner,activeUntil]=await Promise.all([land.ownerOf(selected),current.shieldActiveUntil(selected)]);
   const mine=owner.toLowerCase()===requestedWallet.toLowerCase();
   const shieldButton=$("targetShieldBtn");
   if(shieldButton){shieldButton.style.display=mine?"":"none";shieldButton.disabled=!mine||shields===0n||BigInt(activeUntil)>BigInt(Math.floor(Date.now()/1000));}
   const attackButton=$("targetAttackBoostBtn");
   if(attackButton)attackButton.disabled=boosts===0n||combatActionInFlight||attackButton.style.display==="none";
   const shieldButton=$("targetShieldBtn");
   if(shieldButton)shieldButton.disabled=!mine||shields===0n||BigInt(activeUntil)>BigInt(Math.floor(Date.now()/1000));
  }catch(_){
   setDisabled("targetShieldBtn",true);setDisabled("targetAttackBoostBtn",true);
  }
 }
}

function readConsumableQuantity(id){
 const raw=String($(id)?.value||"").trim();
 if(!/^[1-9][0-9]*$/.test(raw))return 0n;
 try{const value=BigInt(raw);return value<=100n?value:0n}catch{return 0n}
}

async function buyCombatConsumable(kind){
 if(!combatConsumables||!wld||!wallet)throw Error("El contrato de consumibles no está conectado.");
 if(window.WC_WORLD_APP_BATCH_READY!==true)throw Error("La compra requiere la operación atómica de aprobación + compra validada para World App.");
 const isShield=kind==="shield";
 const quantity=readConsumableQuantity(isShield?"shieldQuantity":"boostQuantity");
 if(quantity===0n)throw Error("Ingresá una cantidad entera entre 1 y 100.");
 const price=isShield?await combatConsumables.SHIELD_PRICE():await combatConsumables.ATTACK_BOOST_PRICE();
 const total=price*quantity;
 const method=isShield?"buyShields":"buyAttackBoosts";
 const before=isShield?await combatConsumables.shieldBalanceOf(wallet):await combatConsumables.attackBoostBalanceOf(wallet);
 const batch=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([
  {to:wld.target,data:wld.interface.encodeFunctionData("approve",[combatConsumables.target,total])},
  {to:combatConsumables.target,data:combatConsumables.interface.encodeFunctionData(method,[quantity])}
 ],{provider});
 const after=isShield?await combatConsumables.shieldBalanceOf(wallet):await combatConsumables.attackBoostBalanceOf(wallet);
 if(after-before!==quantity)throw Object.assign(new Error("La compra se confirmó, pero el inventario on-chain no coincide con la cantidad pagada."),{code:"CONSUMABLE_INVENTORY_MISMATCH",transactionHash:batch.transactionHash});
 log("Compra confirmada: "+quantity+" "+(isShield?"escudo(s)":"potenciador(es)")+" · "+fmt(total,18)+" WLD · "+batch.transactionHash);
 notice("consumablesNotice","Compra confirmada y verificada on-chain.","good");
 await refreshCombatConsumables();
 const selected=typeof globeState!=="undefined"?Number(globeState.selected||0):0;
 if(selected&&typeof selectGlobeLand==="function")await selectGlobeLand(selected);
}

async function buyShields(){
 try{await buyCombatConsumable("shield")}catch(error){notice("consumablesNotice",error.shortMessage||error.message||String(error));log("Compra de escudos: "+(error.message||String(error)))}
}
async function buyAttackBoosts(){
 try{await buyCombatConsumable("boost")}catch(error){notice("consumablesNotice",error.shortMessage||error.message||String(error));log("Compra de potenciadores: "+(error.message||String(error)))}
}
async function activateSelectedShield(){
 try{
  const id=typeof globeState!=="undefined"?Number(globeState.selected||0):0;
  if(!id||!combatConsumables)throw Error("Seleccioná primero una parcela propia.");
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(combatConsumables,"activateShield",[id],provider);
  const until=await combatConsumables.shieldActiveUntil(id);
  notice("targetNotice","Escudo activado para la parcela #"+id+" hasta "+new Date(Number(until)*1000).toLocaleTimeString("es-AR")+".","good");
  log("Escudo activado en parcela #"+id+" · "+result.transactionHash);
  await refreshCombatConsumables();
  if(typeof selectGlobeLand==="function")await selectGlobeLand(id);
 }catch(error){notice("targetNotice",error.shortMessage||error.message||String(error));log("Activación de escudo: "+(error.message||String(error)))}
}
async function attackLandWithBoost(){return attackLand(true);}
