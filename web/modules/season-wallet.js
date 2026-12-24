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
  const label=["Inexistente","Programada","Activa","Finalizada"][state]||"—";
  const option=document.createElement("option");
  option.value=String(id);
  option.textContent="Temporada "+id+" · "+label;
  select.appendChild(option);
 }
 seasonId=selected;
 select.value=String(selected);
 select.classList.remove("hidden");
}

async function loadSeasonToken(){
 season=await manager.seasons(seasonId);
 token=new ethers.Contract(season.token,TOKEN_ABI,signer);
 tokenDecimals=Number(await token.decimals());
 tokenSymbol=await token.symbol();
 setText("tokenSymbol",tokenSymbol);
}

async function loadSeasonModules(){
 const productionAddress=seasonAddress("productionEngine");
 const combatAddress=seasonAddress("combatEngine");
 const progressionAddress=seasonAddress("landProgression");
 const rankingAddress=seasonAddress("rankingEngine");
 production=productionAddress!==zero?new ethers.Contract(productionAddress,PRODUCTION_ABI,signer):null;
 progression=progressionAddress!==zero?new ethers.Contract(progressionAddress,LAND_PROGRESSION_ABI,signer):null;
 combat=combatAddress!==zero?new ethers.Contract(combatAddress,COMBAT_ABI,signer):null;
 ranking=rankingAddress!==zero?new ethers.Contract(rankingAddress,RANK_ABI,signer):null;
}

async function selectSeason(){
 const selected=Number($("seasonSelect").value);
 if(!selected||selected===seasonId)return;
 seasonId=selected;
 lastAttackBlock=0;attackFeedItems=[];renderAttackFeed();
 await loadSeasonToken();
 await initPublicLive(selected);
 await loadSeasonModules();
 log("Temporada seleccionada: "+seasonId);
 await refreshAll();
}

async function requestDevnetFaucet(){
 try{
  if(!wallet)throw Error("Conectá primero tu billetera.");
  const button=$("faucetBtn");if(button)button.disabled=true;
  const response=await fetch("/api/faucet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:wallet})});
  const data=await response.json();if(!response.ok)throw Error(data.error||"No se pudo entregar el saldo de prueba.");
  log("Saldo de prueba recibido: 100 ETH ficticios y 1.000 mWLD. WLD TX: "+data.mockWldTx);
  await refreshAll();
 }catch(e){log("Faucet: "+(e.message||e));}
 finally{const button=$("faucetBtn");if(button)button.disabled=false;}
}
async function connectWallet(){
 if(walletConnectionInProgress)return;
 walletConnectionInProgress=true;
 let connectStage="provider_detection";
 try{
  if(!window.ethereum)throw Error("Abrí WORLD COLONIES desde una billetera compatible con World Chain.");
  connectStage="provider_initialization";
  provider=new ethers.BrowserProvider(window.ethereum,"any");
  connectStage="account_request";
  await provider.send("eth_requestAccounts",[]);
  connectStage="network_detection";
  let net=await provider.getNetwork();
  const target=Number(cfg.chainId||4801);
  if(Number(net.chainId)!==target){
   connectStage="network_switch";
   try{
    await provider.send("wallet_switchEthereumChain",[{chainId:"0x"+target.toString(16)}]);
   }catch(switchError){
    if(switchError.code!==4902)throw switchError;
    connectStage="network_add";
    const isSepolia=target===4801;
    await provider.send("wallet_addEthereumChain",[{
     chainId:"0x"+target.toString(16),
     chainName:(target===31338)?`WORLD COLONIES Devnet ${target}`:(isSepolia?"World Chain Sepolia":"World Chain"),
     nativeCurrency:{name:"Ether",symbol:"ETH",decimals:18},
     rpcUrls:[cfg.rpcUrl||(isSepolia?"https://worldchain-sepolia.g.alchemy.com/public":"https://worldchain-mainnet.g.alchemy.com/public")]
    }]);
    connectStage="network_switch_retry";
    await provider.send("wallet_switchEthereumChain",[{chainId:"0x"+target.toString(16)}]);
   }
   connectStage="provider_refresh";
   provider=new ethers.BrowserProvider(window.ethereum,"any");
   connectStage="network_verification";
   net=await provider.getNetwork();
  }
  if(Number(net.chainId)!==target)throw Error("La billetera no está conectada a la red configurada.");
  connectStage="signer_access";
  signer=await provider.getSigner();wallet=await signer.getAddress();
  setText("walletState",short(wallet));updateGlobeWallet();$("connectBtn").textContent="Conectada";
  $("networkPill").textContent=(target===31338)?`WORLD COLONIES Devnet ${target} · pruebas`:(target===4801?"World Chain Sepolia · testnet":"World Chain · mainnet");
  if($("faucetBtn"))$("faucetBtn").classList.toggle("hidden",!(target===31338));
  setDisabled("refreshBtn",false);
  if(!configured("seasonManager")||!configured("landNFT")||!configured("landSale")){notice("saleNotice","Contratos aún no configurados. Desplegá el núcleo en Sepolia y completá web/config.js.");log("Wallet conectada, pero faltan direcciones de contratos.");return}
  manager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,signer);
  land=new ethers.Contract(addr("landNFT"),LAND_ABI,signer);
  sale=new ethers.Contract(addr("landSale"),SALE_ABI,signer);
  avatarNFT=configured("combatAvatarNFT")?new ethers.Contract(addr("combatAvatarNFT"),AVATAR_NFT_ABI,signer):null;
  avatarSale=configured("combatAvatarSale")?new ethers.Contract(addr("combatAvatarSale"),AVATAR_SALE_ABI,signer):null;
  vault=configured("prizeVault")?new ethers.Contract(addr("prizeVault"),VAULT_ABI,signer):null;
  await loadSeasonOptions();
  await loadSeasonToken();
  await loadSeasonModules();
  const landWldAddress=await sale.wld();
  wld=new ethers.Contract(landWldAddress,ERC20_ABI,signer);
  if(avatarSale){
   const avatarWldAddress=await avatarSale.wld();
   if(avatarWldAddress.toLowerCase()!==landWldAddress.toLowerCase())throw Error("La venta de avatares y la venta de parcelas no usan el mismo token WLD.");
   const configuredAvatarNFT=await avatarSale.avatarNFT();
   if(!avatarNFT||configuredAvatarNFT.toLowerCase()!==addr("combatAvatarNFT").toLowerCase())throw Error("La dirección del NFT de avatares no coincide con el contrato de venta.");
  }
  setText("tokenSymbol",tokenSymbol);
  notice("saleNotice","Conectado a contratos de la temporada "+seasonId+".","good");
  if(!combat)notice("combatNotice","Combate no configurado para esta temporada.");
  else notice("combatNotice","Combate determinista conectado. Cada resultado aparece tras confirmarse on-chain.","good");
  log("Conectada "+wallet+" · temporada "+seasonId);
  await refreshAll();
  clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(!refreshAllInFlight&&!landPurchaseInFlight&&!avatarPurchaseInFlight)refreshAll().catch(()=>{});},45000);
  clearInterval(liveRefreshTimer);liveRefreshTimer=setInterval(()=>{if(!refreshAllInFlight&&!landPurchaseInFlight&&!avatarPurchaseInFlight)refreshLiveViews().catch(()=>{});},15000);
  await initPublicLive(seasonId);
 }catch(e){
  const details={stage:connectStage,message:e?.message||String(e),shortMessage:e?.shortMessage,code:e?.code,info:e?.info?.error?.message,providerError:e?.error?.message,data:e?.data};
  const msg=e?.shortMessage||e?.info?.error?.message||e?.error?.message||e?.message||String(e);
  log("Conexión: "+msg+" · etapa="+connectStage+" · detalle="+JSON.stringify(details));
  notice("saleNotice",msg||"No se pudo conectar.");
 }finally{
  walletConnectionInProgress=false;
 }
}

