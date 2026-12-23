const { ethers } = require("hardhat");
require("dotenv").config();

async function main() {
  const [operator] = await ethers.getSigners();
  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  const landAddress = process.env.LAND_NFT_ADDRESS;
  const seasonId = BigInt(process.env.SEASON_ID || "0");
  if (!managerAddress || !ethers.isAddress(managerAddress)) throw new Error("SEASON_MANAGER_ADDRESS is required.");
  if (!landAddress || !ethers.isAddress(landAddress)) throw new Error("LAND_NFT_ADDRESS is required.");
  if (seasonId <= 0n) throw new Error("SEASON_ID must be a positive integer.");

  const manager = await ethers.getContractAt("SeasonManager", managerAddress);
  if ((await manager.owner()).toLowerCase() !== operator.address.toLowerCase()) {
    throw new Error("The signer must own SeasonManager to run the season-close procedure.");
  }
  if (await manager.isGamePaused()) throw new Error("Resume the game before finalizing a season.");
  const season = await manager.seasons(seasonId);
  if (season.token === ethers.ZeroAddress) throw new Error("Unknown season.");
  if (await manager.gameTimestamp() < season.endTime) throw new Error("The season has not reached its end.");

  const modules = await manager.closureModules(seasonId);
  const productionAddress = modules.productionEngine;
  const rankingAddress = modules.rankingEngine;
  const vaultAddress = modules.prizeVault;
  if ([productionAddress, rankingAddress, vaultAddress].some(a => a === ethers.ZeroAddress)) {
    throw new Error("Season closure modules are not configured.");
  }

  const land = await ethers.getContractAt("SeasonalLandNFT", landAddress);
  const production = await ethers.getContractAt("ProductionEngine", productionAddress);
  const ranking = await ethers.getContractAt("RankingEngine", rankingAddress);
  const vault = await ethers.getContractAt("PrizeVault", vaultAddress);
  const total = Number(await land.totalMintedForSeason(seasonId));
  const batchLimit = Number(await production.MAX_LANDS_PER_CLAIM());

  if (!(await production.allProductionFinalized())) {
    let pending = [];
    for (let localId = 1; localId <= total; localId++) {
      const tokenId = await land.tokenIdForSeason(seasonId, localId);
      if (!(await production.finalizedAtSeasonEnd(tokenId))) pending.push(tokenId);
      if (pending.length === batchLimit || (localId === total && pending.length > 0)) {
        console.log("Finalizing production batch:", pending.length, "parcels");
        const tx = await production.finalizeProduction(pending);
        await tx.wait();
        pending = [];
        console.log("Finalized through local parcel", localId, "of", total);
      }
    }
  }

  if (!(await production.allProductionFinalized())) {
    throw new Error("Production finalization is incomplete; do not finalize ranking yet.");
  }
  if (!(await ranking.finalized())) {
    console.log("Finalizing ranking and prize allocations…");
    await (await vault.finalizeSeason(seasonId)).wait();
  } else if (!(await vault.seasonFinalized(seasonId))) {
    throw new Error("Ranking is finalized but PrizeVault is not; inspect the season before proceeding.");
  }

  if (!(await manager.seasonCloseVerified(seasonId))) {
    console.log("Verifying complete season close…");
    await (await manager.verifySeasonClose(seasonId)).wait();
  }

  console.log(JSON.stringify({
    seasonId: seasonId.toString(),
    parcelsFinalized: (await production.finalizedLandCount()).toString(),
    totalParcels: total,
    rankingFinalized: await ranking.finalized(),
    prizesFinalized: await vault.seasonFinalized(seasonId),
    closeVerified: await manager.seasonCloseVerified(seasonId),
    realSeasonEnd: (await manager.realSeasonEndTimestamp(seasonId)).toString(),
    claimDeadline: (await vault.claimDeadline(seasonId)).toString()
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
