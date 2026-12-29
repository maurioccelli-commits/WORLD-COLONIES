"use strict";

const { ethers } = require("hardhat");

function requiredAddress(name) {
  const value = process.env[name];
  if (!value || !ethers.isAddress(value) || value === ethers.ZeroAddress) {
    throw new Error(name + " must be a deployed contract address.");
  }
  return value;
}

async function main() {
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  if (chainId !== 4801) {
    throw new Error("Read-only verification is restricted to World Chain Sepolia (4801).");
  }
  if (!/^\\d+$/.test(process.env.SEASON_ID || "") || Number(process.env.SEASON_ID) < 1) {
    throw new Error("SEASON_ID must explicitly identify the season being verified.");
  }
  const seasonId = BigInt(process.env.SEASON_ID);
  const addresses = {
    manager: requiredAddress("SEASON_MANAGER_ADDRESS"),
    vault: requiredAddress("MERKLE_PRIZE_VAULT_ADDRESS"),
    registry: requiredAddress("PLAYER_REGISTRY_ADDRESS"),
    adminAssets: requiredAddress("ADMIN_ASSET_CONTROLLER_ADDRESS"),
    progression: requiredAddress("LAND_PROGRESSION_ADDRESS"),
    land: requiredAddress("LAND_NFT_ADDRESS"),
    landSale: requiredAddress("LAND_SALE_ADDRESS"),
    avatar: requiredAddress("AVATAR_NFT_ADDRESS"),
    avatarSale: requiredAddress("AVATAR_SALE_ADDRESS"),
    production: requiredAddress("PRODUCTION_ENGINE_ADDRESS"),
    ranking: requiredAddress("RANKING_ENGINE_ADDRESS"),
    combat: requiredAddress("COMBAT_ENGINE_ADDRESS"),
    eventEngine: requiredAddress("SEASON_EVENT_ENGINE_ADDRESS")
  };

  const manager = await ethers.getContractAt("SeasonManager", addresses.manager);
  const vault = await ethers.getContractAt("MerklePrizeVault", addresses.vault);
  const registry = await ethers.getContractAt("PlayerRegistry", addresses.registry);
  const adminAssets = await ethers.getContractAt("AdminAssetController", addresses.adminAssets);
  const progression = await ethers.getContractAt("LandProgression", addresses.progression);
  const land = await ethers.getContractAt("SeasonalLandNFT", addresses.land);
  const landSale = await ethers.getContractAt("SeasonalLandSale", addresses.landSale);
  const avatar = await ethers.getContractAt("CombatAvatarNFT", addresses.avatar);
  const avatarSale = await ethers.getContractAt("CombatAvatarSale", addresses.avatarSale);
  const production = await ethers.getContractAt("ProductionEngine", addresses.production);
  const ranking = await ethers.getContractAt("RankingEngine", addresses.ranking);
  const combat = await ethers.getContractAt("CombatEngine", addresses.combat);
  const eventEngine = await ethers.getContractAt("SeasonEventEngine", addresses.eventEngine);

  const season = await manager.seasons(seasonId);
  if (season.token === ethers.ZeroAddress) throw new Error("Season does not exist.");
  const token = await ethers.getContractAt("SeasonToken", season.token);
  const [adminOwner, expectedAdminOwner, expectedWldToken, vaultWld, vaultOwner, managerVault,
    vaultManager, reviewPeriod, claimWindow, winnerLimit, prizePool] = await Promise.all([
    manager.owner(), requiredAddress("EXPECTED_ADMIN_OWNER_ADDRESS"), requiredAddress("EXPECTED_WLD_TOKEN_ADDRESS"),
    vault.wld(), vault.owner(), manager.prizeVaultForSeason(seasonId), vault.seasonManager(),
    vault.ROOT_REVIEW_PERIOD(), vault.PRIZE_CLAIM_WINDOW(), ranking.maxWinners(), vault.prizePool(seasonId)
  ]);

  const checks = [
    ["manager owner matches administrator", adminOwner.toLowerCase() === expectedAdminOwner.toLowerCase()],
    ["Merkle vault owner matches administrator", vaultOwner.toLowerCase() === adminOwner.toLowerCase()],
    ["Merkle vault uses the configured WLD token", vaultWld.toLowerCase() === expectedWldToken.toLowerCase()],
    ["Merkle vault points to SeasonManager", vaultManager.toLowerCase() === addresses.manager.toLowerCase()],
    ["SeasonManager registers the Merkle vault", managerVault.toLowerCase() === addresses.vault.toLowerCase()],
    ["Merkle root review period is 24 hours", BigInt(reviewPeriod) === 86400n],
    ["prize claim window is 30 days", BigInt(claimWindow) === 30n * 86400n],
    ["ranking supports exactly 100 winners", BigInt(winnerLimit) === 100n],
    ["prize pool is non-negative", BigInt(prizePool) >= 0n],
    ["player registry belongs to administrator", (await registry.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["season manager belongs to administrator", (await manager.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["land NFT belongs to administrator", (await land.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["land sale belongs to administrator", (await landSale.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["avatar NFT belongs to administrator", (await avatar.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["avatar sale belongs to administrator", (await avatarSale.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["admin asset controller belongs to administrator", (await adminAssets.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["land progression belongs to administrator", (await progression.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["ranking season id", BigInt(await ranking.seasonId()) === seasonId],
    ["ranking season manager", (await ranking.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["ranking season end", BigInt(await ranking.seasonEnd()) === BigInt(season.endTime)],
    ["token points to ranking", (await token.rankingEngine()).toLowerCase() === addresses.ranking.toLowerCase()],
    ["vault authorizes land sale", await vault.authorizedSales(addresses.landSale)],
    ["vault authorizes avatar sale", await vault.authorizedSales(addresses.avatarSale)],
    ["land inventory cap is 18000", BigInt(await land.MAX_LANDS()) === 18000n],
    ["sale inventory ends at parcel 16500", BigInt(await land.MAX_SALE_LAND_ID()) === 16500n],
    ["special reward inventory begins at parcel 16501", BigInt(await land.FIRST_REWARD_LAND_ID()) === 16501n],
    ["land NFT uses expected player registry", (await land.playerRegistry()).toLowerCase() === addresses.registry.toLowerCase()],
    ["avatar NFT uses expected player registry", (await avatar.playerRegistry()).toLowerCase() === addresses.registry.toLowerCase()],
    ["admin controller uses expected registry", (await adminAssets.registry()).toLowerCase() === addresses.registry.toLowerCase()],
    ["admin controller uses expected land NFT", (await adminAssets.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["admin controller uses expected avatar NFT", (await adminAssets.avatarNFT()).toLowerCase() === addresses.avatar.toLowerCase()],
    ["land NFT points to admin controller", (await land.adminController()).toLowerCase() === addresses.adminAssets.toLowerCase()],
    ["avatar NFT points to admin controller", (await avatar.adminController()).toLowerCase() === addresses.adminAssets.toLowerCase()],
    ["progression points to expected land NFT", (await progression.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["progression points to expected manager", (await progression.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["progression uses expected season token", (await progression.seasonToken()).toLowerCase() === season.token.toLowerCase()],
    ["progression uses expected season", BigInt(await progression.seasonId()) === seasonId],
    ["progression admin controller is wired", (await progression.adminController()).toLowerCase() === addresses.adminAssets.toLowerCase()],
    ["admin controller owns progression mapping", (await adminAssets.progressionForSeason(seasonId)).toLowerCase() === addresses.progression.toLowerCase()],
    ["admin controller and progression share owner", (await adminAssets.owner()).toLowerCase() === (await progression.owner()).toLowerCase()],
    ["land sale is wired to land NFT", (await land.sale()).toLowerCase() === addresses.landSale.toLowerCase()],
    ["land sale uses expected NFT", (await landSale.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["land sale uses expected manager", (await landSale.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["land sale uses expected Merkle vault", (await landSale.prizeVault()).toLowerCase() === addresses.vault.toLowerCase()],
    ["avatar sale is wired to avatar NFT", (await avatar.sale()).toLowerCase() === addresses.avatarSale.toLowerCase()],
    ["avatar sale uses expected NFT", (await avatarSale.avatarNFT()).toLowerCase() === addresses.avatar.toLowerCase()],
    ["avatar sale uses expected Merkle vault", (await avatarSale.prizeVault()).toLowerCase() === addresses.vault.toLowerCase()],
    ["production module is authorized to mint", await token.minters(addresses.production)],
    ["SeasonToken has expected production engine", (await token.productionEngine()).toLowerCase() === addresses.production.toLowerCase()],
    ["combat module is authorized to move eligibility", await token.combatControllers(addresses.combat)],
    ["season manager points to expected event engine", (await manager.eventEngineForSeason(seasonId)).toLowerCase() === addresses.eventEngine.toLowerCase()],
    ["event engine points to expected season manager", (await eventEngine.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["event engine owner follows season manager owner", (await eventEngine.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["production uses expected season", BigInt(await production.seasonId()) === seasonId],
    ["production uses expected land NFT", (await production.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["production uses expected manager", (await production.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["combat uses expected season", BigInt(await combat.seasonId()) === seasonId],
    ["combat uses expected manager", (await combat.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["combat uses expected land NFT", (await combat.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["combat uses expected avatar NFT", (await combat.avatarNFT()).toLowerCase() === addresses.avatar.toLowerCase()],
    ["combat uses expected production engine", (await combat.productionEngine()).toLowerCase() === addresses.production.toLowerCase()],
    ["combat uses expected season token", (await combat.seasonToken()).toLowerCase() === season.token.toLowerCase()],
    ["combat uses expected land progression", (await combat.landProgression()).toLowerCase() === addresses.progression.toLowerCase()],
    ["land sale remains stopped", !(await landSale.saleStarted())],
    ["avatar sale remains stopped", !(await avatarSale.saleStarted())],
    ["ranking is not prematurely finalized", !(await ranking.finalized())]
  ];

  const failures = checks.filter(([, ok]) => !ok);
  console.log(JSON.stringify({
    network: "World Chain Sepolia",
    chainId,
    seasonId: seasonId.toString(),
    seasonToken: season.token,
    seasonStart: Number(season.startTime),
    seasonEnd: Number(season.endTime),
    prizePool: prizePool.toString(),
    checks: checks.map(([name, ok]) => ({ name, result: ok ? "PASS" : "FAIL" })),
    result: failures.length === 0 ? "PASS" : "FAIL"
  }, null, 2));
  if (failures.length) throw new Error("World Chain Sepolia verification failed: " + failures.map(([name]) => name).join(", "));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
