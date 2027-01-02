const { ethers } = require("hardhat");
const fs = require("fs");

const APPROVED_PRIZE_SCHEDULE_BPS = [1500, 1000, 700, 500, 400, 350, 300, 250, 200, 150, ...Array(20).fill(100), ...Array(20).fill(50), ...Array(50).fill(33)];

function parsePrizeSchedule() {
  const raw = process.env.PRIZE_SCHEDULE_BPS;
  const values = raw ? raw.split(",").map(value => Number(value.trim())) : APPROVED_PRIZE_SCHEDULE_BPS;
  if (values.length !== 100 || values.some(v => !Number.isInteger(v) || v <= 0)) {
    throw new Error("PRIZE_SCHEDULE_BPS must contain exactly 100 positive integer basis-point shares.");
  }
  if (values.reduce((sum, value) => sum + value, 0) !== 10000 || values.some((value, index) => value !== APPROVED_PRIZE_SCHEDULE_BPS[index])) {
    throw new Error("PRIZE_SCHEDULE_BPS must exactly match the approved 100-position schedule and total 10000 basis points.");
  }
  return values;
}
async function deployContract(name, args = []) {
  const Factory = await ethers.getContractFactory(name);
  const contract = await Factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);

  if (chainId === 480) {
    throw new Error(
      "MAINNET BLOCKED: WORLD COLONIES is not audited; the approved 100-position prize schedule and tie allocation require CI verification and independent audit. " +
      "Do not deploy or accept real WLD."
    );
  }
  const expectedChainId = Number(process.env.WORLD_COLONIES_DEVNET_CHAIN_ID || 31338);
  if (chainId !== expectedChainId) throw new Error(`DEVNET SAFETY STOP: expected chainId ${expectedChainId}, got ${chainId}.`);

  // Validate all local configuration before broadcasting any deployment transaction.
  const schedule = parsePrizeSchedule();
  const maxWinners = Number(process.env.MAX_WINNERS || 100);
  if (!Number.isInteger(maxWinners) || maxWinners !== 100 || schedule.length !== 100) {
    throw new Error("MAX_WINNERS must be 100 and the prize schedule must contain exactly 100 positions.");
  }

  const developmentTreasury = process.env.DEVELOPMENT_TREASURY_ADDRESS || deployer.address;
  const creatorTreasury = process.env.CREATOR_TREASURY_ADDRESS || deployer.address;
  if (!ethers.isAddress(developmentTreasury) || !ethers.isAddress(creatorTreasury)) {
    throw new Error("Development and creator treasury addresses must be valid EVM addresses.");
  }

  const required = ["SEASON_DURATION_DAYS", "SEASON_TOKEN_NAME", "SEASON_TOKEN_SYMBOL", "LAND_PRESALE_DURATION_SECONDS", "LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD", "ATTACK_BOOST_PRICE_WLD"];
  for (const key of required) {
    if (!process.env[key] || !process.env[key].trim()) throw new Error(key + " must be explicitly configured for this devnet season.");
  }
  const seasonDurationDays = BigInt(process.env.SEASON_DURATION_DAYS);
  if (seasonDurationDays <= 0n || seasonDurationDays > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("SEASON_DURATION_DAYS must be a positive safe integer.");
  const price = ethers.parseUnits(process.env.LAND_PRICE_WLD, 18);
  const avatarPrice = ethers.parseUnits(process.env.COMBAT_AVATAR_PRICE_WLD, 18);
  const shieldPrice = ethers.parseUnits(process.env.SHIELD_PRICE_WLD, 18);
  const attackBoostPrice = ethers.parseUnits(process.env.ATTACK_BOOST_PRICE_WLD, 18);
  const productionRate = ethers.parseUnits(process.env.TOKENS_PER_LAND_PER_HOUR || "10", 18);
  const seasonDelay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "30");
  const presaleDurationSeconds = BigInt(process.env.LAND_PRESALE_DURATION_SECONDS);
  if (seasonDelay < 10n) throw new Error("Devnet preparation delay must be at least 10 seconds.");
  if (presaleDurationSeconds < 0n || presaleDurationSeconds > 0xffffffffffffffffn) {
    throw new Error("LAND_PRESALE_DURATION_SECONDS must be a non-negative uint64.");
  }
  const seasonTokenName = process.env.SEASON_TOKEN_NAME.trim();
  const seasonTokenSymbol = process.env.SEASON_TOKEN_SYMBOL.trim();
  if (!seasonTokenName || !seasonTokenSymbol) throw new Error("Devnet season token name and symbol must be explicitly configured.");

  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  let wld;
  let mock;
  let mockWldAddress = null;
  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    wld = wldAddress;
  } else {
    mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }

  const latest = await ethers.provider.getBlock("latest");
  const presaleStart = BigInt(latest.timestamp) + seasonDelay;
  const seasonStart = presaleStart + presaleDurationSeconds;

  console.log("Deploying WORLD COLONIES isolated local devnet core", {
    chainId,
    deployer: deployer.address,
    wld,
    landPriceWld: process.env.LAND_PRICE_WLD,
    productionTokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "10",
    seasonStart: seasonStart.toString(),
    maxWinners,
    prizeScheduleBps: schedule
  });

  const manager = await deployContract("SeasonManager", [deployer.address]);
  const seasonTx = await manager.createSeason(seasonTokenName, seasonTokenSymbol, seasonStart, Number(seasonDurationDays));
  await seasonTx.wait();
  const seasonId = await manager.seasonCount();
  await (await manager.setSeasonPrices(seasonId, price, avatarPrice, shieldPrice, attackBoostPrice)).wait();

  const ranking = await deployContract("RankingEngine", [
    await manager.getAddress(),
    seasonId,
    maxWinners
  ]);
  await (await manager.setSeasonRankingEngine(seasonId, await ranking.getAddress())).wait();

  const vault = await deployContract("PrizeVault", [
    deployer.address,
    wld,
    await manager.getAddress()
  ]);
  await (await vault.setRankingEngine(seasonId, await ranking.getAddress())).wait();
  await (await vault.setPrizeSchedule(seasonId, schedule.slice(0, maxWinners))).wait();

  const land = await deployContract("SeasonalLandNFT", [deployer.address]);
  await (await land.configureSeasonIdentity(seasonId)).wait();
  const landDeploymentReceipt = await land.deploymentTransaction().wait();
  const deploymentBlock = landDeploymentReceipt.blockNumber;
  const sale = await deployContract("SeasonalLandSale", [
    deployer.address,
    wld,
    await land.getAddress(),
    await manager.getAddress(),
    await vault.getAddress(),
    developmentTreasury,
    creatorTreasury,
    price
  ]);
  await (await vault.setSaleAuthorization(await sale.getAddress(), true)).wait();
  await (await land.setSale(await sale.getAddress())).wait();

  const avatarNFT = await deployContract("CombatAvatarNFT", [deployer.address]);
  await (await avatarNFT.configureSeasonIdentity(seasonId)).wait();
  await (await manager.setSeasonAvatarNFT(seasonId, await avatarNFT.getAddress())).wait();
  const avatarSale = await deployContract("CombatAvatarSale", [
    deployer.address,
    wld,
    await avatarNFT.getAddress(),
    await manager.getAddress(),
    await vault.getAddress(),
    developmentTreasury,
    creatorTreasury,
    avatarPrice
  ]);
  await (await vault.setSaleAuthorization(await avatarSale.getAddress(), true)).wait();
  await (await avatarNFT.setSale(await avatarSale.getAddress())).wait();

  const production = await deployContract("ProductionEngine", [
    await land.getAddress(),
    await manager.getAddress(),
    seasonId,
    productionRate
  ]);
  await (await manager.setSeasonModule(seasonId, await production.getAddress(), true, false)).wait();

  const eventEngine = await deployContract("SeasonEventEngine", [
    deployer.address,
    await manager.getAddress()
  ]);
  await (await manager.setSeasonEventEngine(seasonId, await eventEngine.getAddress())).wait();

  const progression = await deployContract("LandProgression", [
    await land.getAddress(),
    await manager.getAddress(),
    (await manager.seasons(seasonId)).token,
    seasonId,
    deployer.address,
    ethers.ZeroAddress
  ]);
  await (await manager.setSeasonModule(seasonId, await progression.getAddress(), false, true)).wait();

  const combat = await deployContract("CombatEngine", [
    await land.getAddress(),
    await avatarNFT.getAddress(),
    await manager.getAddress(),
    await production.getAddress(),
    (await manager.seasons(seasonId)).token,
    await progression.getAddress(),
    seasonId
  ]);
  await (await manager.setSeasonModule(seasonId, await combat.getAddress(), false, true)).wait();
  await (await manager.setSeasonClosureModules(seasonId, await production.getAddress(), await vault.getAddress())).wait();
  // Isolated devnet fixture: emulate an already-seeded initial pool; production uses
  // the real SeasonLiquidityManager and must complete the actual WLD/token seed first.
  await (await manager.setSeasonLandPresaleDuration(seasonId, Number(presaleDurationSeconds))).wait();
  const liquidityStatus = await deployContract("MockSeasonLiquiditySeedStatus", [
    await manager.getAddress(),
    seasonId
  ]);
  await (await manager.setSeasonLiquidityManager(seasonId, await liquidityStatus.getAddress())).wait();
  await (await liquidityStatus.setPoolSeeded(true)).wait();
  await manager.openLandSales(seasonId);
  await (await sale.startSale()).wait();
  const latestBeforeLandSales = await ethers.provider.getBlock("latest");
  const landSalesStart = Math.max(Number(seasonStart), Number(latestBeforeLandSales.timestamp) + 1);
  if (landSalesStart >= Number((await manager.seasons(seasonId)).endTime)) throw new Error("Devnet deployment took longer than the season.");
  await ethers.provider.send("evm_setNextBlockTimestamp", [landSalesStart]);
  await ethers.provider.send("evm_mine", []);
  const signers = await ethers.getSigners();
  const botAccounts = [], botLandIds = [];
  let nextLandId = 1;
  for (let i = 1; i <= 8; i++) {
    const bot = signers[i];
    await (await mock.mint(bot.address, ethers.parseUnits("10000", 18))).wait();
    await (await mock.connect(bot).approve(await sale.getAddress(), ethers.MaxUint256)).wait();
    await (await mock.connect(bot).approve(await avatarSale.getAddress(), ethers.MaxUint256)).wait();
    const ids = i === 1 ? [nextLandId++, nextLandId++, nextLandId++] : [nextLandId++];
    for (const id of ids) await (await sale.connect(bot).buyLand(id)).wait();
    botAccounts.push(bot.address); botLandIds.push(ids);
  }

  const avatarOpeningTime = Number(seasonStart) + 5 * 86400;
  const latestBeforeAvatars = await ethers.provider.getBlock("latest");
  const avatarSalesStart = Math.max(avatarOpeningTime, Number(latestBeforeAvatars.timestamp) + 1);
  if (avatarSalesStart >= Number((await manager.seasons(seasonId)).endTime)) throw new Error("Devnet season ended before the phase-two avatar window.");
  await ethers.provider.send("evm_setNextBlockTimestamp", [avatarSalesStart]);
  await ethers.provider.send("evm_mine", []);
  for (let i = 1; i <= 8; i++) await (await avatarSale.connect(signers[i]).buyAvatars(1)).wait();

  const addresses = {
    network: "WORLD COLONIES isolated devnet",
    chainId,
    deployer: deployer.address,
    wld,
    mockWldAddress,
    seasonId: seasonId.toString(),
    seasonStart: seasonStart.toString(),
    seasonDurationSeconds: 15 * 24 * 60 * 60,
    deploymentBlock,
    landNFT: await land.getAddress(),
    landSale: await sale.getAddress(),
    combatAvatarNFT: await avatarNFT.getAddress(),
    combatAvatarSale: await avatarSale.getAddress(),
    avatarPriceWld: "2.5",
    seasonManager: await manager.getAddress(),
    seasonToken: (await manager.seasons(seasonId)).token,
    productionEngine: await production.getAddress(),
    seasonLiquidityManager: await liquidityStatus.getAddress(),
    seasonEventEngine: await eventEngine.getAddress(),
    rankingEngine: await ranking.getAddress(),
    prizeVault: await vault.getAddress(),
    combatEngine: await combat.getAddress(),
    landProgression: await progression.getAddress(),
    botAccounts,
    botLandIds,
    combatStatus: "DEPLOYED TO ISOLATED DEVNET; fake-token combat is active only during the configured season window",
    landSaleStatus: "STARTED ON ISOLATED DEVNET WITH MOCK WLD ONLY",
    avatarSaleStatus: "STARTED ON ISOLATED DEVNET WITH MOCK WLD ONLY",
    provisionalParameters: {
      landPriceWld: process.env.LAND_PRICE_WLD || "1",
      tokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "10",
      prizeScheduleBps: schedule,
      maxWinners
    }
  };

  fs.writeFileSync("/tmp/devnet-deployment.json", JSON.stringify(addresses, null, 2));
  console.log(JSON.stringify(addresses, null, 2));
  console.log("Isolated devnet only: mock WLD sales started; no Sepolia or Mainnet transaction was sent.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
