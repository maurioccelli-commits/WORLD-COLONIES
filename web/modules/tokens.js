async function loadSeasonToken(){
 season=await manager.seasons(seasonId);
 token=new ethers.Contract(season.token,TOKEN_ABI,provider);
 tokenDecimals=Number(await token.decimals());
 tokenSymbol=await token.symbol();
 setText("tokenSymbol",tokenSymbol);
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
 const url=seasonTokenMarketUrl();
 setText("marketSeasonLabel","Temporada "+seasonId+" · "+short(season.token));
 setText("marketTokenSymbol",tokenSymbol);
 setDisabled("buySeasonTokenBtn",!url);
 setDisabled("sellSeasonTokenBtn",!url);
 notice("marketNotice",url
  ?"Pool de esta temporada configurado. Elegí comprar o vender; Uniswap abrirá el mercado para que revises y confirmes el intercambio."
  :"El mercado de esta temporada todavía no está configurado. Las operaciones se habilitarán cuando se registre el enlace oficial de su pool de Uniswap.",
  url?"good":"warn");
}

function openSeasonTokenMarket(direction){
 const url=seasonTokenMarketUrl();
 if(!url){
  notice("marketNotice","No hay un pool de Uniswap configurado para la temporada "+seasonId+". No se inició ninguna operación.","warn");
  return;
 }
 window.open(url,"_blank","noopener,noreferrer");
 log((direction==="sell"?"Venta":"Compra")+" de "+tokenSymbol+": mercado de Uniswap abierto; revisá el par, el importe y el deslizamiento antes de confirmar.");
}
