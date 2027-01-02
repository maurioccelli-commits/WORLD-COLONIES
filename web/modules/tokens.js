let seasonTokenRevealed=false;

async function loadSeasonToken(){
 season=await manager.seasons(seasonId);
 token=new ethers.Contract(season.token,TOKEN_ABI,provider);
 tokenDecimals=Number(await token.decimals());
 seasonTokenRevealed=!!(await manager.isSeasonActive(seasonId));
 tokenSymbol=seasonTokenRevealed?await token.symbol():"";
 setText("tokenSymbol",seasonTokenRevealed?tokenSymbol:"TOKEN OCULTO");
 updateSeasonTokenMarket();
}

async function refreshSeasonTokenReveal(){
 if(!readProvider||!configured("seasonManager"))return;
 const id=Number(liveSeasonId||seasonId||cfg.seasonId||0);
 if(!id)return;
 const publicManager=new ethers.Contract(addr("seasonManager"),MANAGER_ABI,readProvider);
 const active=!!(await publicManager.isSeasonActive(id));
 if(active===seasonTokenRevealed)return;
 seasonTokenRevealed=active;
 const currentToken=(typeof token!=="undefined"&&token)?token:
  (typeof liveToken!=="undefined"&&liveToken?liveToken:null);
 tokenSymbol=active&&currentToken?await currentToken.symbol():"";
 if(typeof liveToken!=="undefined"&&liveToken)liveTokenSymbol=active?await liveToken.symbol():"";
 setText("tokenSymbol",active?tokenSymbol:"TOKEN OCULTO");
 updateSeasonTokenMarket();
}

function seasonTokenMarketUrl(){
 const configured=cfg.seasonTokenPoolUrls?.[String(seasonId)]||cfg.seasonTokenPoolUrl||"";
 if(!configured)return "";
 try{
  const url=new URL(configured);
  return url.protocol==="https:"?url.href:"";
 }catch{return ""}
}

function updateSeasonTokenMarket(){
 const url=seasonTokenRevealed?seasonTokenMarketUrl():"";
 setText("marketSeasonLabel","Temporada "+seasonId);
 setText("marketTokenSymbol",seasonTokenRevealed?tokenSymbol:"Token de temporada oculto");
 setDisabled("buySeasonTokenBtn",!seasonTokenRevealed||!url);
 setDisabled("sellSeasonTokenBtn",!seasonTokenRevealed||!url);
 notice("marketNotice",!seasonTokenRevealed
  ?"El nombre y el mercado del token se revelarán al comenzar oficialmente la temporada."
  :url
   ?"Mercado de esta temporada habilitado. Elegí comprar o vender; Uniswap abrirá el mercado para que revises y confirmes el intercambio."
   :"El mercado de esta temporada todavía no está configurado. Las operaciones se habilitarán cuando se registre el enlace oficial de su pool de Uniswap.",
  !seasonTokenRevealed?"warn":url?"good":"warn");
}

async function openSeasonTokenMarket(direction){
 if(!seasonTokenRevealed||!manager||!await manager.isSeasonActive(seasonId)){
  seasonTokenRevealed=false;
  tokenSymbol="";
  setText("tokenSymbol","TOKEN OCULTO");
  updateSeasonTokenMarket();
  notice("marketNotice","El mercado del token todavía no está habilitado. Se abrirá automáticamente al comenzar la temporada.","warn");
  return;
 }
 const url=seasonTokenMarketUrl();
 if(!url){
  notice("marketNotice","No hay un pool de Uniswap configurado para la temporada "+seasonId+". No se inició ninguna operación.","warn");
  return;
 }
 window.open(url,"_blank","noopener,noreferrer");
 log((direction==="sell"?"Venta":"Compra")+" de "+tokenSymbol+": mercado de Uniswap abierto; revisá el par, el importe y el deslizamiento antes de confirmar.");
}
