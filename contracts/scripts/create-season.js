const { ethers } = require("hardhat");

const APPROVED_PRIZE_SCHEDULE_BPS = [2000, 1500, 1000, 800, 700, 600, 500, 400, 300, 200, ...Array(10).fill(150), ...Array(10).fill(50)];

function parsePrizeSchedule() {
  const raw = process.env.PRIZE_SCHEDULE_BPS;
  const values = raw ? raw.split(",").map(value => Number(value.trim())) : APPROVED_PRIZE_SCHEDULE_BPS;
  if (values.length !== 30 || values.some(v => !Number.isInteger(v) || v <= 0)) {
    throw new Error("PRIZE_SCHEDULE_BPS must contain exactly 30 positive integer basis-point shares.");
  }
  if (values.reduce((sum, value) => sum + value, 0) !== 10000 || values.some((value, index) => value !== APPROVED_PRIZE_SCHEDULE_BPS[index])) {
    throw new Error("PRIZE_SCHEDULE_BPS must exactly match the approved 30-position schedule and total 10000 basis points.");
  }
  return values;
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

  const manager = await ethers.getContractAt("SeasonManager", managerAddress);
  const vault = await ethers.getContractAt("PrizeVault", vaultAddress);
  const managerOwner = await manager.owner();
  const vaultOwner = await vault.owner();
  if (managerOwner.toLowerCase() !== operator.address.toLowerCase() || vaultOwner.toLowerCase() !== operator.address.toLowerCase()) {
    throw new Error("This legacy helper cannot execute owner-only calls through the 2-of-3 Safe. The deployed game is Safe-owned; do not transfer ownership to the operator. A Safe-compatible future-season setup workflow is still pending.");
  }
  const count = await manager.seasonCount();
  const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
  const delay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "86400");
  if (delay < 3600n) throw new Error("SEASON_START_DELAY_SECONDS must be at least 3600.");
  let startTime = now + delay;
  if (count > 0n) {
    const previous = await manager.seasons(count);
    if (BigInt(previous.endTime) > startTime) startTime = BigInt(previous.endTime);
  }

  const seasonId = count + 1n;
  const tokenName = process.env.SEASON_TOKEN_NAME || ("WORLD COLONIES Season " + seasonId);
  const tokenSymbol = process.env.SEASON_TOKEN_SYMBOL || ("WC-S" + seasonId);
  const schedule = parsePrizeSchedule();
  const maxWinners = Number(process.env.MAX_WINNERS || 30);
  if (!Number.isInteger(maxWinners) || maxWinners < 1 || maxWinners !== 30 || schedule.length !== 30) {
    throw new Error("MAX_WINNERS must be 30 and the prize schedule must contain exactly 30 positions.");
  }
  const productionRate = ethers.parseUnits(process.env.TOKENS_PER_LAND_PER_HOUR || "10", 18);

  const tx = await manager.createSeason(tokenName, tokenSymbol, startTime);
  await tx.wait();
  const season = await manager.seasons(seasonId);

  const ranking = await deploy("RankingEngine", [managerAddress, seasonId, maxWinners]);
  await (await manager.setSeasonRankingEngine(seasonId, await ranking.getAddress())).wait();
  await (await vault.setRankingEngine(seasonId, await ranking.getAddress())).wait();
  await (await vault.setPrizeSchedule(seasonId, schedule.slice(0, maxWinners))).wait();

  const production = await deploy("ProductionEngine", [landAddress, managerAddress, seasonId, productionRate]);
  await (await manager.setSeasonModule(seasonId, await production.getAddress(), true, false)).wait();

  const adminControllerAddress = process.env.ADMIN_ASSET_CONTROLLER_ADDRESS;
  if (!adminControllerAddress || !ethers.isAddress(adminControllerAddress)) throw new Error("ADMIN_ASSET_CONTROLLER_ADDRESS must point to the existing multisig-owned grant controller.");
  const adminSafeAddress = process.env.ADMIN_MULTISIG_ADDRESS;
  if (!adminSafeAddress || !ethers.isAddress(adminSafeAddress)) throw new Error("ADMIN_MULTISIG_ADDRESS must be the verified 2-of-3 Safe.");
  const progression = await deploy("LandProgression", [landAddress, managerAddress, season.token, seasonId, adminSafeAddress, adminControllerAddress]);
  await (await manager.setSeasonModule(seasonId, await progression.getAddress(), false, true)).wait();

  const result = {
    chainId,
    seasonId: seasonId.toString(),
    seasonToken: season.token,
    startTime: Number(season.startTime),
    endTime: Number(season.endTime),
    productionEngine: await production.getAddress(),
    landProgression: await progression.getAddress(),
    rankingEngine: await ranking.getAddress(),
    prizeVault: vaultAddress,
    landNFT: landAddress,
    configuredBy: operator.address,
    combatEngine: null,
    combatStatus: "NOT CONFIGURED: a verified World Chain randomness provider is still required.",
    provisionalParameters: {
      tokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "10",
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
