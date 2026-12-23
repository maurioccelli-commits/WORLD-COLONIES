const { ethers } = require("hardhat");

const APPROVED_TOP30_BPS = [
  2000, 1500, 1000, 800, 700, 600, 500, 400, 300, 200,
  150, 150, 150, 150, 150, 150, 150, 150, 150, 150,
  50, 50, 50, 50, 50, 50, 50, 50, 50, 50
];

function parsePrizeSchedule() {
  const raw = process.env.PRIZE_SCHEDULE_BPS;
  if (raw) {
    const supplied = raw.split(",").map(value => Number(value.trim()));
    if (supplied.length !== APPROVED_TOP30_BPS.length ||
        supplied.some((value, index) => value !== APPROVED_TOP30_BPS[index])) {
      throw new Error("The approved 30-position prize schedule is fixed and cannot be overridden.");
    }
  }
  return [...APPROVED_TOP30_BPS];
}

async function deploy(name, args) {
  const Factory = await ethers.getContractFactory(name);
  const contract = await Factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}

async function main() {
  const [operator] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  if (chainId !== 4801) {
    throw new Error("New-season deployment is limited to World Chain Sepolia (4801). Mainnet remains blocked.");
  }

  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  const vaultAddress = process.env.PRIZE_VAULT_ADDRESS;
  const landAddress = process.env.LAND_NFT_ADDRESS;
  for (const [name, address] of [["SEASON_MANAGER_ADDRESS", managerAddress], ["PRIZE_VAULT_ADDRESS", vaultAddress], ["LAND_NFT_ADDRESS", landAddress]]) {
    if (!address || !ethers.isAddress(address)) throw new Error(name + " must be a valid deployed contract address.");
  }

  const land = await ethers.getContractAt("SeasonalLandNFT", landAddress, operator);
  const manager = await ethers.getContractAt("SeasonManager", managerAddress, operator);
  const configuredClock = await land.seasonClock();
  if (configuredClock === ethers.ZeroAddress) await (await land.setSeasonClock(managerAddress)).wait();
  else if (configuredClock.toLowerCase() !== managerAddress.toLowerCase()) throw new Error("LAND_NFT is linked to a different season clock.");
  const vault = await ethers.getContractAt("PrizeVault", vaultAddress, operator);
  const managerOwner = await manager.owner();
  const vaultOwner = await vault.owner();
  if (managerOwner.toLowerCase() !== operator.address.toLowerCase() || vaultOwner.toLowerCase() !== operator.address.toLowerCase()) {
    throw new Error("The signer must be the direct owner of both SeasonManager and PrizeVault. If administration was transferred to a Safe 2-of-3, submit season creation and configuration through the Safe; this script currently supports direct-owner execution only.");
  }
  const count = await manager.seasonCount();
  const now = BigInt(await manager.gameTimestamp());
  const delay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "522000");
  if (delay < 518400n + 1n) throw new Error("SEASON_START_DELAY_SECONDS must be at least 6 days: three days of inter-season preparation followed by a 72-hour presale.");
  let startTime = now + delay;
  if (count > 0n) {
    const previous = await manager.seasons(count);
    const earliestStart = BigInt(previous.endTime) + 6n * 24n * 60n * 60n;
    if (startTime < earliestStart) startTime = earliestStart;
  }

  const seasonId = count + 1n;
  const tokenName = process.env.SEASON_TOKEN_NAME || ("WORLD COLONIES Season " + seasonId);
  const tokenSymbol = process.env.SEASON_TOKEN_SYMBOL || ("WC-S" + seasonId);
  const schedule = parsePrizeSchedule();
  const maxWinners = schedule.length;
  if (maxWinners !== 30 || (process.env.MAX_WINNERS && Number(process.env.MAX_WINNERS) !== 30)) {
    throw new Error("WORLD COLONIES uses the approved fixed top-30 prize ranking; MAX_WINNERS must be 30.");
  }
  const productionRate = ethers.parseUnits("1", 18);

  const tx = await manager.createSeason(tokenName, tokenSymbol, startTime);
  await tx.wait();
  const season = await manager.seasons(seasonId);

  const ranking = await deploy("RankingEngine", [managerAddress, seasonId, maxWinners]);
  await (await manager.setSeasonRankingEngine(seasonId, await ranking.getAddress())).wait();
  await (await vault.setRankingEngine(seasonId, await ranking.getAddress())).wait();
  await (await vault.setPrizeSchedule(seasonId, schedule.slice(0, maxWinners))).wait();

  const production = await deploy("ProductionEngine", [landAddress, managerAddress, seasonId, productionRate]);
  await (await manager.setSeasonModule(seasonId, await production.getAddress(), true, false)).wait();
  await (await manager.setSeasonBurner(seasonId, await production.getAddress(), true)).wait();
  await (await ranking.setProductionEngine(await production.getAddress())).wait();

  const forceAllocation = await deploy("ForceAllocationEngine", [
    operator.address,
    landAddress,
    managerAddress,
    seasonId
  ]);
  await (await manager.setSeasonModule(seasonId, await forceAllocation.getAddress(), false, true)).wait();

  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  if (!wldAddress || !ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS must be a valid WLD contract address.");
  const avatarShop = await deploy("AvatarShop", [operator.address, wldAddress, managerAddress]);
  if (process.env.AVATAR_PRICE_WLD) {
    await (await avatarShop.setAvatarPrice(ethers.parseUnits(process.env.AVATAR_PRICE_WLD, 18))).wait();
  }
  const avatarRevenueRecipient = process.env.AVATAR_REVENUE_RECIPIENT || "";
  if (avatarRevenueRecipient) {
    if (!ethers.isAddress(avatarRevenueRecipient)) throw new Error("AVATAR_REVENUE_RECIPIENT must be a valid EVM address.");
    await (await avatarShop.setRevenueRecipient(avatarRevenueRecipient)).wait();
  }

  const shieldEngine = await deploy("ShieldEngine", [
    operator.address,
    landAddress,
    managerAddress,
    seasonId
  ]);
  await (await manager.setSeasonBurner(seasonId, await shieldEngine.getAddress(), true)).wait();

  const attackBoostEngine = await deploy("AttackBoostEngine", [operator.address, managerAddress]);

  const combat = await deploy("CombatEngine", [
    landAddress,
    managerAddress,
    await production.getAddress(),
    season.token,
    await forceAllocation.getAddress(),
    await avatarShop.getAddress(),
    await shieldEngine.getAddress(),
    await attackBoostEngine.getAddress(),
    seasonId
  ]);
  await (await manager.setSeasonModule(seasonId, await combat.getAddress(), false, false)).wait();
  await (await production.setCombatEngine(await combat.getAddress())).wait();
  await (await forceAllocation.setCombatEngine(await combat.getAddress())).wait();
  await (await avatarShop.setCombatEngine(await combat.getAddress())).wait();
  await (await attackBoostEngine.setCombatEngine(await combat.getAddress())).wait();

  const objectiveEngine = await deploy("ObjectiveEngine", [
    operator.address,
    landAddress,
    managerAddress,
    await production.getAddress(),
    await shieldEngine.getAddress(),
    await attackBoostEngine.getAddress(),
    seasonId
  ]);
  const eventRegistry = await deploy("SeasonEventRegistry", [operator.address, managerAddress, seasonId]);
  await (await combat.setObjectiveEngine(await objectiveEngine.getAddress())).wait();
  await (await objectiveEngine.setCombatEngine(await combat.getAddress())).wait();
  await (await land.setRewardEngine(await objectiveEngine.getAddress())).wait();
  await (await production.setObjectiveEngine(await objectiveEngine.getAddress())).wait();
  await (await shieldEngine.setRewardModule(await objectiveEngine.getAddress(), true)).wait();
  await (await attackBoostEngine.setRewardModule(await objectiveEngine.getAddress(), true)).wait();
  await (await manager.setSeasonClosureModules(seasonId, await production.getAddress(), await ranking.getAddress(), await vault.getAddress())).wait();
  const avatarSalesConfigured = Boolean(process.env.AVATAR_PRICE_WLD && avatarRevenueRecipient);
  if (avatarSalesConfigured) await (await avatarShop.enableSales()).wait();

  const result = {
    chainId,
    seasonId: seasonId.toString(),
    seasonToken: season.token,
    startTime: Number(season.startTime),
    endTime: Number(season.endTime),
    productionEngine: await production.getAddress(),
    forceAllocationEngine: await forceAllocation.getAddress(),
    rankingEngine: await ranking.getAddress(),
    prizeVault: vaultAddress,
    landNFT: landAddress,
    configuredBy: operator.address,
    avatarShop: await avatarShop.getAddress(),
    shieldEngine: await shieldEngine.getAddress(),
    attackBoostEngine: await attackBoostEngine.getAddress(),
    objectiveEngine: await objectiveEngine.getAddress(),
    eventRegistry: await eventRegistry.getAddress(),
    avatarPriceWld: process.env.AVATAR_PRICE_WLD || null,
    avatarRevenueRecipient: avatarRevenueRecipient || null,
    avatarSalesStatus: avatarSalesConfigured ? "ENABLED" : "DISABLED: configure AVATAR_PRICE_WLD and AVATAR_REVENUE_RECIPIENT",
    combatEngine: await combat.getAddress(),
    combatStatus: "DEPLOYED: deterministic immediate combat",
    provisionalParameters: {
      tokensPerLandPerHour: "1",
      prizeScheduleBps: schedule.slice(0, maxWinners),
      maxWinners
    }
  };

  console.log(JSON.stringify(result, null, 2));
  console.log("Season created and configured. No sale, liquidity pool or combat module was activated.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
