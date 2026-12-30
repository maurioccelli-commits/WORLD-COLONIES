/* World App-only wallet bootstrap. No injected-wallet or browser fallback. */
(function(){
 const unavailableMessage="WORLD COLONIES funciona exclusivamente dentro de World App. Abrí esta Mini App desde World App para conectar tu billetera y jugar.";
 function showUnavailable(message){
  document.body.classList.add("world-app-unavailable");
  let panel=document.getElementById("worldAppUnavailable");
  if(!panel){
   panel=document.createElement("section");
   panel.id="worldAppUnavailable";
   panel.setAttribute("role","status");
   panel.style.cssText="position:fixed;inset:0;z-index:99999;display:grid;place-items:center;padding:24px;background:#07111c;color:#edf6fb;font:16px/1.5 system-ui";
   const card=document.createElement("div");
   card.style.cssText="max-width:460px;padding:26px;border:1px solid #28445a;border-radius:18px;background:#0e1c2b;text-align:center";
   const title=document.createElement("h1");title.textContent="WORLD COLONIES";
   const body=document.createElement("p");body.textContent=message||unavailableMessage;
   card.append(title,body);panel.append(card);document.body.append(panel);
  }else{
   const p=panel.querySelector("p");if(p)p.textContent=message||unavailableMessage;
  }
 }
 function describeError(error){
  const message=error?.message||error?.errorMessage||error?.error||String(error);
  const code=error?.errorCode||error?.code;
  return code ? message+" (código: "+code+")" : message;
 }
 window.WCWorldAppReady=(async function(){
  try{
   const config=window.WORLD_COLONIES_CONFIG||{};
   const appId=typeof config.worldAppId==="string"?config.worldAppId.trim():"";
   if(!/^app_[a-f0-9]{32}$/i.test(appId)){
    throw new Error("Falta un App ID válido en la configuración de WORLD COLONIES.");
   }
   const sdk=await import("https://cdn.jsdelivr.net/npm/@worldcoin/minikit-js@2.0.3/+esm");
   const MiniKit=sdk.MiniKit;
   if(!MiniKit||typeof MiniKit.install!=="function"||typeof MiniKit.isInWorldApp!=="function"||typeof sdk.getWorldAppProvider!=="function"){
    throw new Error("El SDK 2.0.3 no expone las funciones MiniKit requeridas.");
   }
   if(!MiniKit.isInWorldApp()){
    showUnavailable(unavailableMessage+" (World App no detectado por MiniKit).");
    return {available:false,reason:"outside_world_app"};
   }
   const installed=MiniKit.install(appId);
   if(installed&&installed.success===false){
    throw new Error(describeError(installed));
   }
   const worldProvider=sdk.getWorldAppProvider();
   if(!worldProvider||typeof worldProvider.request!=="function"){
    throw new Error("MiniKit se instaló, pero no se pudo obtener el proveedor nativo de World App.");
   }
   window.WC_MINIKIT=MiniKit;
   window.WC_WORLD_PROVIDER=worldProvider;
   window.WC_WORLD_APP_BATCH_READY=false; // Enabled only after atomic batch + receipt tests pass inside World App.
   document.body.classList.remove("world-app-unavailable");
   const panel=document.getElementById("worldAppUnavailable");if(panel)panel.remove();
   return {available:true,chainId:480,appId};
  }catch(error){
   const detail=describeError(error);
   showUnavailable("No se pudo inicializar la conexión segura de World App. Actualizá World App e intentá abrir WORLD COLONIES nuevamente. Diagnóstico: "+detail);
   return {available:false,reason:"minikit_initialization_failed",error};
  }
 })();
})();
