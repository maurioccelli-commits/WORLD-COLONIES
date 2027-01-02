const { ethers } = require("hardhat");
const { validateAdminOwner, validateSafeController } = require("./admin-owner-validation");
const { MAX_WINNERS, PRIZE_SCHEDULE_BPS } = require("./ranking-indexer");

function requiredAddress(name) {
  const value = process.env[name];
  if (!value || !ethers.isAddress(value)) {
    throw new Error(name + " must be a deployed contract address.");
  }
  return value;
}
function requiredValue(name) {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") throw new Error(name + " must be explicitly configured.");
  return value.trim();
}

async function main() {
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  if (chainId !== 480) throw new Error("Read-only production verification requires World Chain Mainnet (480).");

  const seasonId = BigInt(process.env.SEASON_ID || "1");
  const addresses = {
    manager: requiredAddress("SEASON_MANAGER_ADDRESS"),
    vault: requiredAddress("PRIZE_VAULT_ADDRESS"),
    registry: requiredAddress("PLAYER_REGISTRY_ADDRESS"),
    adminAssets: requiredAddress("ADMIN_ASSET_CONTROLLER_ADDRESS"),
    progression: requiredAddress("LAND_PROGRESSION_ADDRESS"),
    land: requiredAddress("LAND_NFT_ADDRESS"),
    landSale: requiredAddress("LAND_SALE_ADDRESS"),
    avatar: requiredAddress("AVATAR_NFT_ADDRESS"),
    avatarSale: requiredAddress("AVATAR_SALE_ADDRESS"),
    production: requiredAddress("PRODUCTION_ENGINE_ADDRESS"),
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
  const combat = await ethers.getContractAt("CombatEngine", addresses.combat);
  const eventEngine = await ethers.getContractAt("SeasonEventEngine", addresses.eventEngine);

  const season = await manager.seasons(seasonId);
  if (season.token === ethers.ZeroAddress) throw new Error("Season does not exist.");
  const token = await ethers.getContractAt("SeasonToken", season.token);
  const schedule = PRIZE_SCHEDULE_BPS;
  const scheduleBps = BigInt(schedule.reduce((sum, share) => sum + share, 0));
  const tokenRankingAddress = await token.rankingEngine();
  const configuredRankingAddress = process.env.RANKING_ENGINE_ADDRESS?.trim() || "";
  if (configuredRankingAddress && !ethers.isAddress(configuredRankingAddress)) {
    throw new Error("RANKING_ENGINE_ADDRESS must be a valid optional auxiliary contract address.");
  }
  if (configuredRankingAddress && tokenRankingAddress.toLowerCase() !== configuredRankingAddress.toLowerCase()) {
    throw new Error("The optional RankingEngine address does not match SeasonToken.rankingEngine().");
  }
  let ranking = null;
  if (tokenRankingAddress !== ethers.ZeroAddress) {
    if ((await ethers.provider.getCode(tokenRankingAddress)) === "0x") {
      throw new Error("SeasonToken references an auxiliary RankingEngine address without contract code.");
    }
    ranking = await ethers.getContractAt("RankingEngine", tokenRankingAddress);
  }
  const adminOwner = await manager.owner();
  const expectedAdminOwner = requiredAddress("EXPECTED_ADMIN_OWNER_ADDRESS");
  const expectedAdminSafe = requiredAddress("EXPECTED_ADMIN_SAFE_ADDRESS");
  const expectedSafeSigner = requiredAddress("EXPECTED_ADMIN_SAFE_SIGNER_ADDRESS");
  if (expectedSafeSigner.toLowerCase() !== expectedAdminOwner.toLowerCase()) throw new Error("EXPECTED_ADMIN_SAFE_SIGNER_ADDRESS must equal EXPECTED_ADMIN_OWNER_ADDRESS.");
  await validateAdminOwner({address:expectedAdminOwner,provider:ethers.provider,ethers,ownerType:"eoa"});
  await validateSafeController({safeAddress:expectedAdminSafe,expectedSigner:expectedAdminOwner,provider:ethers.provider,ethers});
  const expectedWldToken = requiredAddress("EXPECTED_WLD_TOKEN_ADDRESS");
  const expectedPrices = {
    land: ethers.parseEther(requiredValue("EXPECTED_LAND_PRICE_WLD")),
    avatar: ethers.parseEther(requiredValue("EXPECTED_AVATAR_PRICE_WLD")),
    shield: ethers.parseEther(requiredValue("EXPECTED_SHIELD_PRICE_WLD")),
    boost: ethers.parseEther(requiredValue("EXPECTED_ATTACK_BOOST_PRICE_WLD"))
  };
  const expectedDurationDays = BigInt(requiredValue("EXPECTED_SEASON_DURATION_DAYS"));
  const expectedPresaleSeconds = BigInt(requiredValue("EXPECTED_LAND_PRESALE_DURATION_SECONDS"));
  const actualDurationSeconds = BigInt(season.endTime) - BigInt(season.startTime);
  const actualPresaleSeconds = await manager.landPresaleDuration(seasonId);
  const presaleConfigured = await manager.landPresaleDurationConfigured(seasonId);
  let previousSeasonPresaleNonOverlap = true;
  if (seasonId > 1n) {
    const previousSeason = await manager.seasons(seasonId - 1n);
    previousSeasonPresaleNonOverlap = BigInt(season.startTime) - BigInt(actualPresaleSeconds) >= BigInt(previousSeason.endTime);
  }
  const checks = [
    ["manager has configured admin owner", ethers.isAddress(adminOwner) && adminOwner !== ethers.ZeroAddress],
    ["manager owner matches deployment configuration", adminOwner.toLowerCase() === expectedAdminOwner.toLowerCase()],
    ["vault uses the configured WLD token", season.token !== ethers.ZeroAddress && (await vault.wld()).toLowerCase() === expectedWldToken.toLowerCase()],
    ["player registry belongs to admin owner", (await registry.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["season manager belongs to admin owner", (await manager.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["prize vault belongs to admin owner", (await vault.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["land NFT belongs to admin owner", (await land.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["land sale belongs to admin owner", (await landSale.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["avatar NFT belongs to admin owner", (await avatar.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["avatar sale belongs to admin owner", (await avatarSale.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["admin asset controller belongs to admin owner", (await adminAssets.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["land progression belongs to admin owner", (await progression.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["external indexer schedule contains 100 approved positions", MAX_WINNERS === 100 && schedule.length === 100],
    ["external indexer schedule sums to exactly 100%", scheduleBps === 10000n],
    ["MerklePrizeVault max winners is 100", (await vault.MAX_WINNERS()) === 100n],
    ["MerklePrizeVault claim window is 30 days from manual activation", (await vault.PRIZE_CLAIM_WINDOW()) === 30n * 24n * 60n * 60n],
    ["MerklePrizeVault belongs to the configured SeasonManager", (await vault.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["SeasonManager points to the configured MerklePrizeVault", (await manager.prizeVaultForSeason(seasonId)).toLowerCase() === addresses.vault.toLowerCase()],
    ["optional RankingEngine is correctly linked when configured", !configuredRankingAddress || tokenRankingAddress.toLowerCase() === configuredRankingAddress.toLowerCase()],
    ["optional RankingEngine matches season configuration", !ranking || ((await ranking.seasonId()) === seasonId && (await ranking.seasonManager()).toLowerCase() === addresses.manager.toLowerCase() && (await ranking.seasonEnd()) === season.endTime && (await ranking.maxWinners()) === 100n)],
    ["land inventory cap is 18000", (await land.MAX_LANDS()) === 18000n],
    ["sale inventory ends at parcel 16500", (await land.MAX_SALE_LAND_ID()) === 16500n],
    ["special reward inventory begins at parcel 16501", (await land.FIRST_REWARD_LAND_ID()) === 16501n],
    ["player registry has expected admin owner", (await registry.owner()).toLowerCase() === (await land.owner()).toLowerCase()],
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
    ["progression uses expected season", (await progression.seasonId()) === seasonId],
    ["progression admin controller is wired", (await progression.adminController()).toLowerCase() === addresses.adminAssets.toLowerCase()],
    ["admin controller owns progression mapping", (await adminAssets.progressionForSeason(seasonId)).toLowerCase() === addresses.progression.toLowerCase()],
    ["admin controller and progression share owner", (await adminAssets.owner()).toLowerCase() === (await progression.owner()).toLowerCase()],
    ["land sale is wired to land NFT", (await land.sale()).toLowerCase() === addresses.landSale.toLowerCase()],
    ["land sale uses expected NFT", (await landSale.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["land sale uses expected manager", (await landSale.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["land sale uses expected vault", (await landSale.prizeVault()).toLowerCase() === addresses.vault.toLowerCase()],
    ["avatar sale is wired to avatar NFT", (await avatar.sale()).toLowerCase() === addresses.avatarSale.toLowerCase()],
    ["avatar sale uses expected NFT", (await avatarSale.avatarNFT()).toLowerCase() === addresses.avatar.toLowerCase()],
    ["avatar sale price matches configured season price", (await avatarSale.AVATAR_PRICE()) === expectedPrices.avatar],
    ["all season prices match explicit verification configuration",
      (await manager.landPriceOf(seasonId)) === expectedPrices.land &&
      (await manager.avatarPriceOf(seasonId)) === expectedPrices.avatar &&
      (await manager.shieldPriceOf(seasonId)) === expectedPrices.shield &&
      (await manager.attackBoostPriceOf(seasonId)) === expectedPrices.boost],
    ["season duration matches explicit configuration", actualDurationSeconds === expectedDurationDays * 86400n],
    ["presale duration matches explicit configuration", presaleConfigured && actualPresaleSeconds === expectedPresaleSeconds],
    ["presale does not overlap previous season", previousSeasonPresaleNonOverlap],
    ["avatar sale uses expected vault", (await avatarSale.prizeVault()).toLowerCase() === addresses.vault.toLowerCase()],
    ["PrizeVault authorizes land sale", await vault.authorizedSales(addresses.landSale)],
    ["PrizeVault authorizes avatar sale", await vault.authorizedSales(addresses.avatarSale)],
    ["production module is authorized to mint", await token.minters(addresses.production)],
    ["SeasonToken has exactly the configured production engine", (await token.productionEngine()).toLowerCase() === addresses.production.toLowerCase()],
    ["combat module is authorized to move eligibility", await token.combatControllers(addresses.combat)],
    ["season manager points to expected event engine", (await manager.eventEngineForSeason(seasonId)).toLowerCase() === addresses.eventEngine.toLowerCase()],
    ["event engine points to expected season manager", (await eventEngine.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["event engine owner follows season manager owner", (await eventEngine.owner()).toLowerCase() === adminOwner.toLowerCase()],
    ["production uses expected season", (await production.seasonId()) === seasonId],
    ["production uses expected land NFT", (await production.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["production uses expected manager", (await production.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["combat uses expected season", (await combat.seasonId()) === seasonId],
    ["combat uses expected manager", (await combat.seasonManager()).toLowerCase() === addresses.manager.toLowerCase()],
    ["combat uses expected land NFT", (await combat.landNFT()).toLowerCase() === addresses.land.toLowerCase()],
    ["combat uses expected avatar NFT", (await combat.avatarNFT()).toLowerCase() === addresses.avatar.toLowerCase()],
    ["combat uses expected production engine", (await combat.productionEngine()).toLowerCase() === addresses.production.toLowerCase()],
    ["combat uses expected season token", (await combat.seasonToken()).toLowerCase() === season.token.toLowerCase()],
    ["combat uses expected land progression", (await combat.landProgression()).toLowerCase() === addresses.progression.toLowerCase()],
    ["land sale remains stopped", !(await landSale.saleStarted())],
    ["avatar sale remains stopped", !(await avatarSale.saleStarted())],
    ["optional RankingEngine is not prematurely finalized", !ranking || !(await ranking.finalized())]
  ];

  const failures = checks.filter(([, ok]) => !ok);
  console.log(JSON.stringify({
    network: "World Chain Mainnet",
    chainId,
    seasonId: seasonId.toString(),
    seasonToken: season.token,
    seasonStart: Number(season.startTime),
    seasonEnd: Number(season.endTime),
    scheduleBps: schedule,
    scheduleTotalBps: scheduleBps.toString(),
    checks: checks.map(([name, ok]) => ({ name, result: ok ? "PASS" : "FAIL" })),
    result: failures.length === 0 ? "PASS" : "FAIL"
  }, null, 2));

  if (failures.length !== 0) {
    throw new Error("World Chain Mainnet verification failed: " + failures.map(([name]) => name).join(", "));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
