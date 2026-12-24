let avatarPurchaseInFlight=false;

async function refreshAvatarApproval(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentWld=wld,currentAvatarSale=avatarSale;
 if(!requestedWallet||!currentWld||!currentAvatarSale)return;
 const allowance=await currentWld.allowance(requestedWallet,addr("combatAvatarSale"));
 const price=await currentAvatarSale.AVATAR_PRICE();
 if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const panel=$("avatarApprovalPanel"),status=$("avatarApprovalStatus"),button=$("revokeAvatarApprovalBtn");
 if(!panel||!status||!button)return;
 panel.style.display=allowance>0n?"block":"none";
 if(allowance===0n){status.textContent="No hay autorización activa.";return}
 status.textContent="Autorizado: "+fmtExact(allowance,18)+" WLD. "+(allowance>=price?"Alcanza para la cantidad seleccionada.":"No alcanza para la cantidad seleccionada.");
 button.disabled=avatarPurchaseInFlight;
}

async function refreshAvatarSale(){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentAvatarSale=avatarSale,currentAvatarNFT=avatarNFT,currentWld=wld;
 if(!currentAvatarSale||!currentAvatarNFT||!currentWld||!requestedWallet){
  setText("avatarOwnedCount","0 avatares");
  setText("avatarPrice","—");setText("avatarTotalMinted","—");setText("avatarPurchaseTotal","—");
  setDisabled("buyAvatarsBtn",true);
  if(requestedWallet)notice("avatarSaleNotice","Los contratos de venta de avatares no están configurados en esta red.");
  return;
 }
 try{
  const [price,started,isPaused,owned,totalMinted]=await Promise.all([
   currentAvatarSale.AVATAR_PRICE(),currentAvatarSale.saleStarted(),currentAvatarSale.paused(),currentAvatarNFT.avatarCountOf(requestedWallet),currentAvatarNFT.totalMinted()
  ]);
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  const quantity=readAvatarQuantity(),total=quantity>0n?price*quantity:0n;
  setText("avatarOwnedCount",owned.toString()+" avatares");
  setText("avatarPrice",fmt(price,18)+" WLD");
  setText("avatarTotalMinted",totalMinted.toString());
  setText("avatarPurchaseTotal",quantity>0n?fmt(total,18)+" WLD":"Cantidad inválida");
  const available=!!started&&!isPaused;
  setDisabled("buyAvatarsBtn",!available||quantity===0n||avatarPurchaseInFlight);
  if(!started)notice("avatarSaleNotice","La venta de avatares todavía no fue activada.");
  else if(isPaused)notice("avatarSaleNotice","La venta de avatares está pausada temporalmente.");
  else notice("avatarSaleNotice","Venta activa: "+fmt(price,18)+" WLD por avatar. No hay límite de avatares por billetera.","good");
  await refreshAvatarApproval();
 }catch(e){
  if(sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  setDisabled("buyAvatarsBtn",true);
  notice("avatarSaleNotice","No se pudo consultar la venta de avatares: "+(e.shortMessage||e.message||String(e)));
  log("Avatares: "+(e.shortMessage||e.message||String(e)));
 }
}
