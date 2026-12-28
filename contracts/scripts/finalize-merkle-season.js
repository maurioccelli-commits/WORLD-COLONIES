"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");
const { buildSeasonSnapshot } = require("./ranking-indexer");

const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function productionEngineForSeason(uint256) view returns(address)",
  "function prizeVaultForSeason(uint256) view returns(address)",
  "function isModuleOperational(uint256,uint8) view returns(bool)"
];
const TOKEN_ABI = ["function productionFinalized() view returns(bool)"];
const PRODUCTION_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function productionFinalized() view returns(bool)",
  "function finalizeSeason(uint256 maxLandIds)"
];
const VAULT_ABI = [
  "function owner() view returns(address)",
  "function seasonManager() view returns(address)",
  "function rootPublished(uint256) view returns(bool)",
  "function authorizedFinalizers(uint256,address) view returns(bool)",
  "function seasonFinalized(uint256) view returns(bool)",
  "function publishedAt(uint256) view returns(uint256)",
  "function ROOT_REVIEW_PERIOD() view returns(uint64)",
  "function publishMerkleRoot(uint256,bytes32,uint256,uint256,uint256)",
  "function finalizeSeason(uint256)"
];

async function main() {
  const required=["SEASON_MANAGER_ADDRESS","PRODUCTION_ENGINE_ADDRESS","PRIZE_VAULT_ADDRESS","SEASON_ID","DEPLOYMENT_BLOCK"];
  for(const key of required) if(!process.env[key]) throw new Error("Missing required environment variable: "+key);
  const [operator]=await ethers.getSigners();
  const seasonId=BigInt(process.env.SEASON_ID);
  const manager=new ethers.Contract(process.env.SEASON_MANAGER_ADDRESS,MANAGER_ABI,operator);
  const production=new ethers.Contract(process.env.PRODUCTION_ENGINE_ADDRESS,PRODUCTION_ABI,operator);
  const vault=new ethers.Contract(process.env.PRIZE_VAULT_ADDRESS,VAULT_ABI,operator);
  const [managerOwner,vaultOwner,registeredProduction,registeredVault,season,productionSeason,productionManager,vaultManager]=await Promise.all([
    manager.owner(),vault.owner(),manager.productionEngineForSeason(seasonId),manager.prizeVaultForSeason(seasonId),
    manager.seasons(seasonId),production.seasonId(),production.seasonManager(),vault.seasonManager()
  ]);
  if(managerOwner.toLowerCase()!==vaultOwner.toLowerCase()) {
    throw new Error("SeasonManager and MerklePrizeVault must share the same administrator.");
  }
  const rootAlreadyPublished = await vault.rootPublished(seasonId);
  const canPublishRoot = operator.address.toLowerCase()===vaultOwner.toLowerCase() ||
    await vault.authorizedFinalizers(seasonId,operator.address);
  if(!rootAlreadyPublished && !canPublishRoot) {
    throw new Error("Signer is not authorized to publish a Merkle root. Grant the revocable finalizer role or use the administrator wallet.");
  }
  if(registeredProduction.toLowerCase()!==process.env.PRODUCTION_ENGINE_ADDRESS.toLowerCase()||
     registeredVault.toLowerCase()!==process.env.PRIZE_VAULT_ADDRESS.toLowerCase()||
     productionManager.toLowerCase()!==process.env.SEASON_MANAGER_ADDRESS.toLowerCase()||
     vaultManager.toLowerCase()!==process.env.SEASON_MANAGER_ADDRESS.toLowerCase()||
     BigInt(productionSeason)!==seasonId) {
    throw new Error("SeasonManager, ProductionEngine and MerklePrizeVault addresses do not match the configured season.");
  }
  const latest=await ethers.provider.getBlock("latest");
  if(BigInt(latest.timestamp)<BigInt(season.endTime)) {
    console.log("Season is still active; no finalization transaction was sent.");
    return;
  }

  const token=new ethers.Contract(season.token,TOKEN_ABI,ethers.provider);
  if(!(await production.productionFinalized())) {
    if(!(await manager.isModuleOperational(seasonId,2))) {
      console.log("Production finalization is paused; no transaction was sent.");
      return;
    }
    let batches=0,lastReceipt=null;
    while(!(await production.productionFinalized())) {
      const tx=await production.finalizeSeason(25);
      const receipt=await tx.wait();
      if(!receipt||receipt.status!==1) throw new Error("Production finalization transaction failed.");
      lastReceipt=receipt;batches++;
    }
    if(lastReceipt){
      const confirmations=Math.max(1,Number(process.env.INDEXER_CONFIRMATIONS||6));
      if(confirmations>1)await ethers.provider.waitForTransaction(lastReceipt.hash,confirmations);
    }
    console.log("Production finalized in",batches,"bounded batches; final snapshot confirmation depth checked.");
  }
  if(!(await token.productionFinalized())) throw new Error("SeasonToken and ProductionEngine production-finalized states do not match.");

  if(!(await vault.rootPublished(seasonId))) {
    if(!(await manager.isModuleOperational(seasonId,5))||!(await manager.isModuleOperational(seasonId,6))) {
      console.log("External ranking or prize processing is paused; root publication skipped.");
      return;
    }
    const snapshot=await buildSeasonSnapshot({
      provider:ethers.provider,
      seasonManagerAddress:process.env.SEASON_MANAGER_ADDRESS,
      seasonId,
      fromBlock:Number(process.env.DEPLOYMENT_BLOCK)
    });
    const output=path.resolve(process.env.MERKLE_RANKING_OUTPUT_PATH||("merkle-ranking-season-"+seasonId+".json"));
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(snapshot,null,2)+"\n",{mode:0o600});
    const publish=await vault.publishMerkleRoot(
      seasonId,snapshot.root,snapshot.snapshotBlock,snapshot.winnerCount,BigInt(snapshot.totalAllocated)
    );
    const receipt=await publish.wait();
    if(!receipt||receipt.status!==1) throw new Error("Merkle root publication failed.");
    console.log("Merkle root published for public review:",snapshot.root,"snapshot block",snapshot.snapshotBlock,"winners",snapshot.winnerCount);
  }

  if(await vault.seasonFinalized(seasonId)) {
    console.log("Season Merkle finality is already complete.");
    return;
  }
  const [publishedAt,reviewPeriod]=await Promise.all([vault.publishedAt(seasonId),vault.ROOT_REVIEW_PERIOD()]);
  const reviewEnds=BigInt(publishedAt)+BigInt(reviewPeriod);
  const refreshed=await ethers.provider.getBlock("latest");
  if(BigInt(refreshed.timestamp)<reviewEnds) {
    console.log("Merkle root is published and awaiting the public review period.",{
      reviewEndsAt:new Date(Number(reviewEnds)*1000).toISOString(),
      remainingSeconds:(reviewEnds-BigInt(refreshed.timestamp)).toString()
    });
    return;
  }
  if(!(await manager.isModuleOperational(seasonId,5))||!(await manager.isModuleOperational(seasonId,6))) {
    console.log("External ranking or prize processing is paused; season finality skipped.");
    return;
  }
  const finalize=await vault.finalizeSeason(seasonId);
  const finalReceipt=await finalize.wait();
  if(!finalReceipt||finalReceipt.status!==1) throw new Error("Merkle season finalization failed.");
  console.log("Season finalized. Individual Merkle claims are now enabled.");
}

main().catch(error=>{console.error(error);process.exitCode=1;});
