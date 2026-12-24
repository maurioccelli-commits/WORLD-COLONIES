
async function refreshPlayerRegistration(){
 const button=$("registerPlayerBtn"),status=$("playerRegistrationStatus");
 if(!playerRegistry||!wallet){
  if(button)button.disabled=true;
  if(status)status.textContent="Registro on-chain no configurado o billetera desconectada.";
  return false;
 }
 const registered=await playerRegistry.isRegistered(wallet);
 if(button)button.disabled=registered;
 if(status)status.textContent=registered
  ?"Billetera registrada en el juego. Ya puede recibir parcelas y avatares administrativos."
  :"Esta billetera todavía no está registrada. Registrala para poder recibir concesiones del juego.";
 return registered;
}
async function registerPlayer(){
 const button=$("registerPlayerBtn");
 try{
  if(!wallet||!playerRegistry)throw Error("El registro de jugadores no está configurado en esta red.");
  if(await playerRegistry.isRegistered(wallet)){
   await refreshPlayerRegistration();
   return;
  }
  if(button)button.disabled=true;
  const tx=await playerRegistry.register();
  setText("playerRegistrationStatus","Registro enviado. Esperando confirmación de la red…");
  await tx.wait();
  await refreshPlayerRegistration();
  log("Billetera registrada en WORLD COLONIES: "+wallet);
 }catch(e){
  setText("playerRegistrationStatus",e.shortMessage||e.message||String(e));
  if(button)button.disabled=false;
 }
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
  playerRegistry=configured("playerRegistry")?new ethers.Contract(addr("playerRegistry"),PLAYER_REGISTRY_ABI,signer):null;
  adminAssetController=configured("adminAssetController")?new ethers.Contract(addr("adminAssetController"),ADMIN_ASSET_CONTROLLER_ABI,signer):null;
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
  await refreshPlayerRegistration().catch(e=>log("Registro de jugador: "+(e.message||String(e))));
  clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(!refreshAllInFlight&&!landPurchaseInFlight&&!avatarPurchaseInFlight)refreshAll().catch(()=>{});},45000);
  clearInterval(liveRefreshTimer);liveRefreshTimer=setInterval(()=>{if(!refreshAllInFlight&&!landPurchaseInFlight&&!avatarPurchaseInFlight)refreshLiveViews().catch(()=>{});},15000);
  await initializeAdminPanel().catch(e=>log("Panel administrativo: "+(e.message||String(e))));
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

function reconnectAfterWalletEvent(reason){
 walletSessionEpoch+=1;
 refreshCoordinator.invalidate();
 clearTimeout(walletReconnectTimer);
 if(walletConnectionInProgress)return;
 walletReconnectTimer=setTimeout(()=>{
  log("La billetera cambió ("+reason+"). Actualizando la conexión automáticamente…");
  connectWallet().catch(e=>log("No se pudo recuperar la conexión: "+(e.message||String(e))));
 },500);
}
if(window.ethereum&&typeof window.ethereum.on==="function"){
 window.ethereum.on("accountsChanged",accounts=>{
  if(!Array.isArray(accounts)||accounts.length===0){
   walletSessionEpoch+=1;
   refreshCoordinator.invalidate();clearTimeout(walletReconnectTimer);
   wallet=null;signer=null;manager=null;land=null;sale=null;avatarNFT=null;avatarSale=null;playerRegistry=null;adminAssetController=null;token=null;production=null;combat=null;ranking=null;wld=null;
   hideAdminPanel();
   clearInterval(refreshTimer);clearInterval(liveRefreshTimer);
   setText("walletState","Billetera desconectada");setText("refreshStatus","Esperando billetera");$("connectBtn").textContent="Conectar billetera";
   return;
  }
  reconnectAfterWalletEvent("cambio de cuenta");
 });
 window.ethereum.on("chainChanged",()=>reconnectAfterWalletEvent("cambio de red"));
}
