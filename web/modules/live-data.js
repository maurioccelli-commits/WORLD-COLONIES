async function initPublicLive(requestedSeason=Number(cfg.seasonId||0)){
 if(!configured("seasonManager"))return;
 if(!readProvider)readProvider=new ethers.JsonRpcProvider(cfg.rpcUrl||"https://worldchain-sepolia.g.alchemy.com/public");
 const publicManager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,readProvider);
 const count=Number(await publicManager.seasonCount());
 if(!count)return;
 let selected=requestedSeason>0&&requestedSeason<=count?requestedSeason:Number(await publicManager.nextSeasonForSale());
 if(!selected||selected>count)selected=count;
 liveSeasonId=selected;
 const info=await publicManager.seasons(selected);
 liveToken=new ethers.Contract(info.token,TOKEN_ABI,readProvider);
 liveTokenDecimals=Number(await liveToken.decimals());
 liveTokenSymbol=await publicManager.isSeasonActive(selected)?await liveToken.symbol():"";
 const modules=cfg.seasonContracts?.[String(selected)]||{};
 liveRanking=modules.rankingEngine&&ethers.isAddress(modules.rankingEngine)&&modules.rankingEngine.toLowerCase()!==zero.toLowerCase()?new ethers.Contract(modules.rankingEngine,RANK_ABI,readProvider):null;
 liveCombat=modules.combatEngine&&ethers.isAddress(modules.combatEngine)&&modules.combatEngine.toLowerCase()!==zero.toLowerCase()?new ethers.Contract(modules.combatEngine,COMBAT_ABI,readProvider):null;
 lastAttackBlock=0;attackFeedItems=[];renderAttackFeed();
 await refreshPublicLiveViews();
}

async function refreshPublicLiveViews(){
 if(!readProvider)return {complete:false,skipped:true};
 if(refreshAllInFlight||landPurchaseInFlight||avatarPurchaseInFlight)return {complete:false,skipped:true};
 const outcome=await refreshCoordinator.runMany({
  "revelación del token":()=>refreshSeasonTokenReveal(),
  "fase y permisos":()=>refreshPhaseHud(),
  "ranking público":signal=>refreshPublicRanking(signal),
  "feed de ataques":signal=>pollAttackEvents(signal)
 });
 for(const item of outcome.results){
  if(item.status==="rejected"){
   const e=item.reason||{};
   log("Error "+item.key+": "+(e.shortMessage||e.info?.error?.message||e.error?.message||e.message||String(e)));
  }
 }
 if(!outcome.complete)log("Actualización parcial: las secciones que fallaron volverán a intentarlo sin bloquear las demás.");
 return outcome;
}

async function refreshLiveViews(){
 if(refreshAllInFlight||landPurchaseInFlight||avatarPurchaseInFlight)return {complete:false,skipped:true};
 if(liveRanking||liveCombat)return refreshPublicLiveViews();
 if(wallet&&manager){
  const outcome=await refreshCoordinator.runMany({
   "ranking personal":()=>refreshRanking(),
   "feed de ataques":()=>pollAttackEvents()
  });
  if(!outcome.complete)log("Actualización parcial de datos personales; se reintentará automáticamente.");
  return outcome;
 }
 return {complete:false,skipped:true};
}

window.addEventListener("online",()=>{
 refreshCoordinator.invalidate();
 if(wallet&&manager)refreshAll().catch(e=>log("Reconexión: "+(e.message||String(e))));
 refreshLiveViews().catch(e=>log("Datos públicos: "+(e.message||String(e))));
});
document.addEventListener("visibilitychange",()=>{
 if(document.visibilityState!=="visible")return;
 refreshCoordinator.invalidate();
 if(wallet&&manager)refreshAll().catch(e=>log("Reanudación: "+(e.message||String(e))));
 refreshLiveViews().catch(e=>log("Datos públicos: "+(e.message||String(e))));
});
initPublicLive().catch(()=>{});
liveRefreshTimer=setInterval(()=>{if(!refreshAllInFlight&&!landPurchaseInFlight&&!avatarPurchaseInFlight)refreshPublicLiveViews().catch(()=>{});},15000);
