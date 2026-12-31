
function updateGlobeWallet(){
 const globeWallet=$("globeWallet");
 if(!globeWallet)return;
 globeWallet.textContent=wallet?wallet.toUpperCase():"BILLETERA DESCONECTADA";
}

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
  const requestedWallet=wallet,sessionEpoch=walletSessionEpoch;
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(playerRegistry,"register",[],provider);
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION",transactionHash:result.transactionHash});
  setText("playerRegistrationStatus","Registro confirmado on-chain · "+result.transactionHash);
  const registered=await refreshPlayerRegistration();
  if(!registered)throw Object.assign(new Error("La transacción se confirmó, pero el registro todavía no aparece al consultar PlayerRegistry."),{code:"REGISTRATION_STATE_MISMATCH",transactionHash:result.transactionHash});
  log("Billetera registrada en WORLD COLONIES: "+wallet+" · "+result.transactionHash);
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

const worldAppProvidersWithEvents=new WeakSet();
function bindWorldAppProviderEvents(worldProvider){
 if(!worldProvider||typeof worldProvider.on!=="function"||worldAppProvidersWithEvents.has(worldProvider))return;
 worldAppProvidersWithEvents.add(worldProvider);
 worldProvider.on("accountsChanged",accounts=>{
  if(!Array.isArray(accounts)||accounts.length===0){clearWorldAppWalletSession();return;}
  reconnectAfterWalletEvent("cambio de cuenta");
 });
 worldProvider.on("chainChanged",chainId=>{
  let nextChainId;
  try{nextChainId=Number(BigInt(chainId));}catch(_){nextChainId=NaN;}
  if(nextChainId!==480)clearWorldAppWalletSession();
  else reconnectAfterWalletEvent("cambio de red");
 });
}

async function connectAdminWallet(){
 if(walletConnectionInProgress)return;
 if(!window.ethereum)throw Error("No se detectó MetaMask. Abrí WORLD COLONIES en el navegador donde está instalada la MetaMask que controla la Safe.");
 walletConnectionInProgress=true;
 try{
  provider=new ethers.BrowserProvider(window.ethereum,"any");
  const network=await provider.getNetwork();
  if(Number(network.chainId)!==480)throw Error("MetaMask debe estar en World Chain Mainnet (chain ID 480). Cambiá la red manualmente y volvé a conectar.");
  await provider.send("eth_requestAccounts",[]);
  signer=await provider.getSigner();
  wallet=await signer.getAddress();
  readProvider=provider;
  setText("walletState",short(wallet));
  setText("networkPill","World Chain Mainnet · conexión administrativa MetaMask");
  const button=$("connectAdminBtn");if(button)button.textContent="MetaMask conectada";
  if(!configured("seasonManager"))throw Error("La conexión MetaMask funciona, pero SeasonManager todavía no tiene una dirección Mainnet configurada. La administración se habilitará después del despliegue autorizado de los contratos.");
  manager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,provider);
  vault=configured("prizeVault")?new ethers.Contract(addr("prizeVault"),VAULT_ABI,provider):null;
  const seasonCount=Number(await manager.seasonCount());
  if(seasonCount>0){
   await loadSeasonOptions();
   await loadSeasonToken();
   await loadSeasonModules();
  }else{
   seasonId=0;
   setText("adminAccessStatus","Safe detectada. Todavía no hay temporadas creadas; podés preparar la primera cuando los contratos Mainnet estén desplegados y configurados.");
  }
  const authorized=await initializeAdminPanel();
  if(!authorized)throw Error("Esta cuenta MetaMask no es el propietario 1/1 de la Safe administrativa configurada.");
  log("Acceso administrativo MetaMask verificado para "+wallet+". Las operaciones se preparan como lotes Safe 1/1; no se envían desde esta conexión.");
  switchTab("admin");
 }catch(error){
  setText("adminAccessStatus",error.shortMessage||error.message||String(error));
  throw error;
 }finally{walletConnectionInProgress=false;}
}

async function connectWallet(){
 if(walletConnectionInProgress)return;
 walletConnectionInProgress=true;
 let connectStage="provider_detection";
 try{
  connectStage="world_app_environment";
  const worldApp=await window.WCWorldAppReady;
  if(!worldApp?.available||!window.WC_WORLD_PROVIDER)throw Error("WORLD COLONIES solo admite sesiones abiertas dentro de World App.");
  const target=480;
  if(Number(cfg.chainId)!==target)throw Error("La configuración de producción debe usar World Chain Mainnet (chainId 480).");
  connectStage="provider_initialization";
  provider=new ethers.BrowserProvider(window.WC_WORLD_PROVIDER,"any");
  bindWorldAppProviderEvents(window.WC_WORLD_PROVIDER);
  connectStage="network_preflight";
  const preflightNetwork=await provider.getNetwork();
  if(Number(preflightNetwork.chainId)!==target)throw Error("World App está en una red distinta de World Chain Mainnet (chainId 480). No se solicitará acceso a la billetera ni se cambiará de red automáticamente.");
  connectStage="world_app_wallet_auth";
  await provider.send("eth_requestAccounts",[]);
  connectStage="network_verification";
  const net=await provider.getNetwork();
  if(Number(net.chainId)!==target)throw Error("La red de World App cambió durante la conexión. No se continuará ni se cambiará de red automáticamente.");
  connectStage="signer_access";
  signer=await provider.getSigner();wallet=await signer.getAddress();
  setText("walletState",short(wallet));updateGlobeWallet();$("connectBtn").textContent="Conectada";
  $("networkPill").textContent=(target===31338)?`WORLD COLONIES Devnet ${target} · pruebas`:(target===4801?"World Chain Sepolia · testnet":"World Chain · mainnet");
  if($("faucetBtn"))$("faucetBtn").classList.toggle("hidden",!(target===31338));
  setDisabled("refreshBtn",false);
  if(!configured("seasonManager")||!configured("landNFT")||!configured("landSale")){notice("saleNotice","Los contratos de World Chain Mainnet aún no están configurados. La conexión de World App funciona, pero el juego permanece bloqueado hasta registrar direcciones verificadas.");log("World App conectada, pero faltan direcciones verificadas de contratos Mainnet.");return}
  manager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,provider);
  land=new ethers.Contract(addr("landNFT"),LAND_ABI,provider);
  sale=new ethers.Contract(addr("landSale"),SALE_ABI,provider);
  avatarNFT=configured("combatAvatarNFT")?new ethers.Contract(addr("combatAvatarNFT"),AVATAR_NFT_ABI,provider):null;
  playerRegistry=configured("playerRegistry")?new ethers.Contract(addr("playerRegistry"),PLAYER_REGISTRY_ABI,provider):null;
  adminAssetController=configured("adminAssetController")?new ethers.Contract(addr("adminAssetController"),ADMIN_ASSET_CONTROLLER_ABI,provider):null;
  avatarSale=configured("combatAvatarSale")?new ethers.Contract(addr("combatAvatarSale"),AVATAR_SALE_ABI,provider):null;
  vault=configured("prizeVault")?new ethers.Contract(addr("prizeVault"),VAULT_ABI,provider):null;
  await loadSeasonOptions();
  await loadSeasonToken();
  await loadSeasonModules();
  const landWldAddress=await sale.wld();
  wld=new ethers.Contract(landWldAddress,ERC20_ABI,provider);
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
  log("World App conectada "+wallet+" · temporada "+seasonId);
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
  log("La sesión de World App cambió ("+reason+"). Actualizando la conexión…");
  connectWallet().catch(e=>log("No se pudo recuperar la sesión: "+(e.message||String(e))));
 },500);
}
function clearWorldAppWalletSession(){
 walletSessionEpoch+=1;refreshCoordinator.invalidate();clearTimeout(walletReconnectTimer);
 wallet=null;signer=null;manager=null;land=null;sale=null;avatarNFT=null;avatarSale=null;playerRegistry=null;adminAssetController=null;token=null;production=null;combat=null;combatConsumables=null;ranking=null;wld=null;
 hideAdminPanel();clearInterval(refreshTimer);clearInterval(liveRefreshTimer);
 setText("walletState","Billetera desconectada");setText("refreshStatus","Esperando billetera");
 updateGlobeWallet();
 if($("connectBtn"))$("connectBtn").textContent="Conectar World App";
}
