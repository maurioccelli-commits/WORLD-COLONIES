async function refreshCombat(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentCombat=combat,currentToken=token,currentAvatarNFT=avatarNFT,currentManager=manager;
 if(!currentCombat){
  const balance=currentToken&&requestedWallet?await currentToken.balanceOf(requestedWallet):0n;
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  if($("attackBtn"))$("attackBtn").disabled=true;
  setText("attacksUsed","—");setText("attacksLeft","—");setText("attackPower",fmt(balance,tokenDecimals));setText("attackReserved","—");setText("defenseReserved","—");setText("defenseLands",String(ownedIds.length));setDisabled("assignAttackBtn",true);setDisabled("setDefenseBtn",true);return
 }
 const [used,reserves,avatarCount,phase]=await Promise.all([currentCombat.attacksUsedInWindow(requestedWallet),currentCombat.combatReservesOf(requestedWallet),currentAvatarNFT?currentAvatarNFT.avatarCountOf(requestedWallet):0n,currentManager.seasonState(seasonId)]);
 if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 setText("attacksUsed",Number(used)+" / 5");setText("attacksLeft",String(Math.max(0,5-Number(used))));
 setText("attackPower",fmt(reserves.freeBalance,tokenDecimals));setText("attackReserved",fmt(reserves.activeAttack,tokenDecimals));setText("defenseReserved",fmt(reserves.defense,tokenDecimals));setText("defenseLands",String(ownedIds.length));
 const active=Number(phase)===2;setDisabled("assignAttackBtn",!active||avatarCount===0n||BigInt(reserves.activeAttack)>0n);setDisabled("setDefenseBtn",!active||ownedIds.length===0);
 if($("attackBtn"))$("attackBtn").disabled=Number(used)>=5||!active||BigInt(reserves.activeAttack)===0n;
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
