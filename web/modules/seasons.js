async function refreshSeasonDurationRule(id=seasonId){
 const season=await manager.seasons(id);
 const days=Number(season.endTime-season.startTime)/86400;
 if(Number.isFinite(days)&&days>0)setText("seasonDurationRule","Temporada de "+days+" días");
}

async function startSeasonCountdown(id=seasonId){
 const season=await manager.seasons(id);
 const start=Number(season.startTime),end=Number(season.endTime);
 let presaleStart=start;
 try{presaleStart=Number(await manager.presaleStartTimeOf(id));}catch{presaleStart=start;}
 const tick=()=>{
  const now=Math.floor(Date.now()/1000);
  if(now<presaleStart)setText("seasonStatus",(presaleStart<start?"La preventa comienza en ":"La temporada comienza en ")+timeString(presaleStart-now));
  else if(now<start)setText("seasonStatus","La preventa termina en "+timeString(start-now)+" · parcelas sin producción");
  else if(now<end)setText("seasonStatus","La temporada termina en "+timeString(end-now));
  else setText("seasonStatus","Temporada finalizada");
 };
 tick();
 if(window.wcSeasonCountdownTimer)clearInterval(window.wcSeasonCountdownTimer);
 window.wcSeasonCountdownTimer=setInterval(tick,1000);
}

async function loadSeasonOptions(){
 const count=Number(await manager.seasonCount());
 if(count===0)throw Error("Todavía no hay temporadas creadas.");
 const recommended=Number(await manager.nextSeasonForSale());
 const configured=Number(cfg.seasonId??0);
 const selected=configured>0&&configured<=count?configured:(recommended||count);
 const select=$("seasonSelect");
 select.innerHTML="";
 for(let id=1;id<=count;id++){
  const state=Number(await manager.seasonState(id));
  const label=["Inexistente","Programada","Activa","Finalizada","Preventa"][state]||"—";
  const option=document.createElement("option");
  option.value=String(id);
  option.textContent="Temporada "+id+" · "+label;
  select.appendChild(option);
 }
 seasonId=selected;
 select.value=String(selected);
 await refreshSeasonDurationRule(selected).catch(()=>{});
 await startSeasonCountdown(selected).catch(()=>{});
 select.classList.remove("hidden");
}

async function loadSeasonModules(){
 const productionAddress=seasonAddress("productionEngine");
 const combatAddress=seasonAddress("combatEngine");
 const consumablesAddress=seasonAddress("combatConsumables");
 const progressionAddress=seasonAddress("landProgression");
 const rankingAddress=seasonAddress("rankingEngine");
 production=productionAddress!==zero?new ethers.Contract(productionAddress,PRODUCTION_ABI,provider):null;
 progression=progressionAddress!==zero?new ethers.Contract(progressionAddress,LAND_PROGRESSION_ABI,provider):null;
 combat=combatAddress!==zero?new ethers.Contract(combatAddress,COMBAT_ABI,provider):null;
 combatConsumables=consumablesAddress!==zero?new ethers.Contract(consumablesAddress,COMBAT_CONSUMABLES_ABI,provider):null;
 ranking=rankingAddress!==zero?new ethers.Contract(rankingAddress,RANK_ABI,provider):null;
}

async function selectSeason(){
 const selected=Number($("seasonSelect").value);
 if(!selected||selected===seasonId)return;
 seasonId=selected;
 await refreshSeasonDurationRule(selected).catch(()=>{});
 await startSeasonCountdown(selected).catch(()=>{});
 lastAttackBlock=0;attackFeedItems=[];renderAttackFeed();
 await loadSeasonToken();
 await initPublicLive(selected);
 await loadSeasonModules();
 log("Temporada seleccionada: "+seasonId);
 await refreshAll();
 if($("adminTab")&&!$("adminTab").classList.contains("hidden")){
  invalidateLandGrantPreview();invalidateManualPrizePreview();
  await refreshSeasonFinalizationStatus().catch(e=>log("Estado de cierre: "+(e.message||String(e))));
  runAllHealthChecks().catch(e=>log("Diagnóstico administrativo: "+(e.message||String(e))));
  refreshAdminOperations().catch(e=>log("Controles modulares: "+(e.message||String(e))));
 }
}
