let avatarPurchaseInFlight=false;

async function refreshAvatarApproval(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentWld=wld,currentAvatarSale=avatarSale;
 if(!requestedWallet||!currentWld||!currentAvatarSale||signal?.aborted)return;
 const allowance=await currentWld.allowance(requestedWallet,addr("combatAvatarSale"));
 if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const price=await currentAvatarSale.AVATAR_PRICE();
 if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
 const panel=$("avatarApprovalPanel"),status=$("avatarApprovalStatus"),button=$("revokeAvatarApprovalBtn");
 if(!panel||!status||!button)return;
 panel.style.display=allowance>0n?"block":"none";
 if(allowance===0n){status.textContent="No hay autorización activa.";return}
 status.textContent="Autorizado: "+fmtExact(allowance,18)+" WLD. "+(allowance>=price?"Alcanza para la cantidad seleccionada.":"No alcanza para la cantidad seleccionada.");
 button.disabled=avatarPurchaseInFlight;
}

async function refreshAvatarSale(signal){
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentAvatarSale=avatarSale,currentAvatarNFT=avatarNFT,currentWld=wld;
 if(signal?.aborted)return;
 if(!currentAvatarSale||!currentAvatarNFT||!currentWld||!requestedWallet){
  setText("avatarOwnedCount","0 avatares");
  setText("avatarPrice","—");setText("avatarTotalMinted","—");setText("avatarPurchaseTotal","—");
  setDisabled("buyAvatarsBtn",true);
  if(requestedWallet){notice("avatarSaleNotice","Los contratos de venta de avatares no están configurados en esta red.");throw Error("Contratos de venta de avatares no configurados.");}
  return;
 }
 try{
  const [price,started,isPaused,owned,totalMinted]=await Promise.all([
   currentAvatarSale.AVATAR_PRICE(),currentAvatarSale.saleStarted(),currentAvatarSale.paused(),currentAvatarNFT.avatarCountOf(requestedWallet),currentAvatarNFT.totalMinted()
  ]);
  if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  const quantity=readAvatarQuantity(),total=quantity>0n?price*quantity:0n;
  setText("avatarOwnedCount",owned.toString()+" avatares");
  setText("avatarPrice",fmt(price,18)+" WLD");
  setText("avatarTotalMinted",totalMinted.toString());
  setText("avatarPurchaseTotal",quantity>0n?fmt(total,18)+" WLD":"Cantidad inválida");
  const available=!!started&&!isPaused;
  setDisabled("buyAvatarsBtn",!available||quantity===0n||avatarPurchaseInFlight||window.WC_WORLD_APP_BATCH_READY!==true);
  if(!started)notice("avatarSaleNotice","La venta de avatares todavía no fue activada.");
  else if(isPaused)notice("avatarSaleNotice","La venta de avatares está pausada temporalmente.");
  else if(window.WC_WORLD_APP_BATCH_READY!==true)notice("avatarSaleNotice","La venta está activa en el contrato, pero la compra está deshabilitada hasta validar el lote atómico de World App.");
  else notice("avatarSaleNotice","Venta activa: "+fmt(price,18)+" WLD por avatar. No hay límite de avatares por billetera.","good");
  await refreshAvatarApproval(signal);
 }catch(e){
  if(signal?.aborted||sessionEpoch!==walletSessionEpoch||requestedWallet!==wallet)return;
  setDisabled("buyAvatarsBtn",true);
  notice("avatarSaleNotice","No se pudo consultar la venta de avatares: "+(e.shortMessage||e.message||String(e)));
  log("Avatares: "+(e.shortMessage||e.message||String(e)));
  throw e;
 }
}

function readAvatarQuantity(){
 const raw=String($("avatarQuantity")?.value||"").trim();
 if(!/^[1-9][0-9]*$/.test(raw))return 0n;
 try{return BigInt(raw)}catch{return 0n}
}

async function revokeAvatarApproval(){
 if(avatarPurchaseInFlight||!wld||!avatarSale)return;
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentWld=wld;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 avatarPurchaseInFlight=true;setDisabled("revokeAvatarApprovalBtn",true);setDisabled("buyAvatarsBtn",true);
 try{
  const result=await window.WC_WORLD_TRANSACTIONS.submitContractCall(currentWld,"approve",[addr("combatAvatarSale"),0n],provider);
  const remaining=await currentWld.allowance(requestedWallet,addr("combatAvatarSale"));
  if(remaining!==0n)throw Object.assign(new Error("La transacción se confirmó, pero el allowance de avatares no quedó en cero."),{code:"ALLOWANCE_STATE_MISMATCH",transactionHash:result.transactionHash});
  if(isCurrent())log("Autorización de compra de avatares revocada y verificada · "+result.transactionHash);
 }catch(e){if(isCurrent())log(txErrorMessage(e,"Revocación de avatares"));}
 finally{
  avatarPurchaseInFlight=false;
  setDisabled("revokeAvatarApprovalBtn",false);setDisabled("buyAvatarsBtn",false);
  if(isCurrent())await refreshAvatarSale().catch(e=>log("No se pudo actualizar el panel de avatares: "+(e.message||String(e))));
  if(refreshAllPending&&wallet&&manager){refreshAllPending=false;queueMicrotask(()=>refreshAll().catch(()=>{}));}
 }
}

async function buyAvatars(){
 if(refreshAllInFlight)refreshAllPending=true;
 if(avatarPurchaseInFlight){log("Ya hay una compra de avatares en curso; esperá su confirmación.");return}
 if(window.WC_WORLD_APP_BATCH_READY!==true){const message="Compra de avatares temporalmente deshabilitada: falta validar la aprobación y compra atómicas de World App. No se envió ninguna transacción.";notice("avatarSaleNotice",message);log(message);return}
 if(!avatarSale||!avatarNFT||!wld||!wallet){const message="Conectá tu billetera y verificá los contratos de avatares.";notice("avatarSaleNotice",message);log(message);return}
 const quantity=readAvatarQuantity();
 if(quantity===0n){notice("avatarSaleNotice","Ingresá una cantidad entera mayor que cero.");return}
 const sessionEpoch=walletSessionEpoch,requestedWallet=wallet,currentSale=avatarSale,currentNFT=avatarNFT,currentWld=wld;
 const isCurrent=()=>sessionEpoch===walletSessionEpoch&&requestedWallet===wallet;
 avatarPurchaseInFlight=true;setDisabled("buyAvatarsBtn",true);setDisabled("revokeAvatarApprovalBtn",true);
 let action="Compra de avatares",confirmed=false;
 try{
  const [price,started,isPaused]=await Promise.all([currentSale.AVATAR_PRICE(),currentSale.saleStarted(),currentSale.paused()]);
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió."),{code:"STALE_SESSION"});
  if(!started)throw Error("La venta de avatares todavía no está activa.");
  if(isPaused)throw Error("La venta de avatares está pausada.");
  if(price===0n||quantity>ethers.MaxUint256/price)throw Error("La cantidad supera el máximo técnico de esta transacción.");
  const total=price*quantity;
  action="Compra atómica de avatares";
  log("Enviando aprobación exacta + buyAvatars("+quantity.toString()+") en una única UserOperation atómica de World App…");
  const batch=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([
   {to:currentWld.target,data:currentWld.interface.encodeFunctionData("approve",[addr("combatAvatarSale"),total])},
   {to:currentSale.target,data:currentSale.interface.encodeFunctionData("buyAvatars",[quantity])}
  ],{provider});
  if(!isCurrent())throw Object.assign(new Error("La sesión de la billetera cambió después de la confirmación."),{code:"STALE_SESSION"});
  const receipt=batch.receipt;
  let purchased=null;
  for(const entry of receipt.logs||[]){
   try{const parsed=currentSale.interface.parseLog(entry);if(entry.address.toLowerCase()===currentSale.target.toLowerCase()&&parsed&&parsed.name==="AvatarsPurchased"&&parsed.args.buyer.toLowerCase()===requestedWallet.toLowerCase()&&BigInt(parsed.args.quantity)===quantity){purchased=parsed.args;break}}catch{}
  }
  if(!purchased)throw Object.assign(new Error("La transacción se confirmó, pero no se encontró el evento AvatarsPurchased esperado. Se requiere reconciliación on-chain."),{code:"PURCHASE_EVENT_MISSING",transactionHash:batch.transactionHash});
  confirmed=true;
  log("Compra atómica confirmada: "+purchased.quantity.toString()+" avatar(es), IDs "+purchased.firstTokenId.toString()+"–"+(BigInt(purchased.firstTokenId)+BigInt(purchased.quantity)-1n).toString()+". · "+batch.transactionHash);
  notice("avatarSaleNotice","Compra confirmada: "+purchased.quantity.toString()+" avatar(es) vinculados permanentemente a tu billetera.","good");
 }catch(e){
  if(isCurrent()){
   const message=txErrorMessage(e,action);
   log(message);notice("avatarSaleNotice",message);
  }
 }finally{
  avatarPurchaseInFlight=false;
  setDisabled("buyAvatarsBtn",false);setDisabled("revokeAvatarApprovalBtn",false);
 }
 if(isCurrent())await refreshAvatarSale().catch(e=>log("No se pudo actualizar el panel de avatares: "+(e.message||String(e))));
 const refreshNeeded=confirmed||refreshAllPending;
 refreshAllPending=false;
 if(refreshNeeded&&wallet&&manager)await refreshAll().catch(e=>log("La compra quedó confirmada; falló la actualización visual: "+(e.message||String(e))));
}
