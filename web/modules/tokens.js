async function loadSeasonToken(){
 season=await manager.seasons(seasonId);
 token=new ethers.Contract(season.token,TOKEN_ABI,signer);
 tokenDecimals=Number(await token.decimals());
 tokenSymbol=await token.symbol();
 setText("tokenSymbol",tokenSymbol);
}
