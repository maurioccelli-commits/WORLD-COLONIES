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
      "MAINNET BLOCKED: WORLD COLONIES is not audited. Complete CI, independent security review, stress/gas tests, avatar economics configuration and Sepolia validation before any mainnet deployment."
    );
  }
  if (chainId !== 4801) {
    throw new Error(`Unsupported chain ID ${chainId}. This script only deploys to World Chain Sepolia (4801).`);
  }

  const adminSafeAddress = process.env.ADMIN_SAFE_ADDRESS || "";
  if (process.env.REQUIRE_ADMIN_SAFE_ADDRESS === "true" && !adminSafeAddress) {
    throw new Error("ADMIN_SAFE_ADDRESS is required when REQUIRE_ADMIN_SAFE_ADDRESS=true.");
  }
  if (adminSafeAddress && !ethers.isAddress(adminSafeAddress)) {
    throw new Error("ADMIN_SAFE_ADDRESS must be a valid EVM Safe wallet address.");
  }
  if (adminSafeAddress) {
    const safeCode = await ethers.provider.getCode(adminSafeAddress);
    if (safeCode === "0x") {
      if (process.env.REQUIRE_ADMIN_SAFE_ADDRESS === "true") {
        throw new Error("ADMIN_SAFE_ADDRESS must be a deployed Safe contract when REQUIRE_ADMIN_SAFE_ADDRESS=true.");
      }
    } else {
      const safe = new ethers.Contract(
        adminSafeAddress,
        [
          "function getThreshold() view returns (uint256)",
          "function getOwners() view returns (address[])"
        ],
        ethers.provider
      );
      let threshold;
      let owners;
      try {
        [threshold, owners] = await Promise.all([safe.getThreshold(), safe.getOwners()]);
      } catch {
        throw new Error("ADMIN_SAFE_ADDRESS has contract code but does not expose the Safe owner/threshold interface.");
      }
      const uniqueOwners = new Set(owners.map(owner => owner.toLowerCase()));
      if (threshold !== 2n || owners.length !== 3 || uniqueOwners.size !== 3) {
        throw new Error("ADMIN_SAFE_ADDRESS must be a Safe with exactly three distinct owners and a 2-of-3 threshold.");
      }
    }
  }

  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  let wld;
  let mockWldAddress = null;
  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    if (await ethers.provider.getCode(wldAddress) === "0x") {
      throw new Error("WLD_TOKEN_ADDRESS must point to a deployed ERC-20 contract.");
    }
    const wldToken = new ethers.Contract(
      wldAddress,
      ["function decimals() view returns (uint8)"],
      ethers.provider
    );
    let wldDecimals;
    try {
      wldDecimals = await wldToken.decimals();
    } catch {
      throw new Error("WLD_TOKEN_ADDRESS does not expose the ERC-20 decimals() interface.");
    }
    if (wldDecimals !== 18n) throw new Error("WLD_TOKEN_ADDRESS must use 18 decimals for the configured WLD-denominated prices.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }

  const developmentTreasury = process.env.DEVELOPMENT_TREASURY_ADDRESS || adminSafeAddress || deployer.address;
  const creatorTreasury = process.env.CREATOR_TREASURY_ADDRESS || deployer.address;
  if (process.env.REQUIRE_ADMIN_SAFE_ADDRESS === "true" && (!wldAddress || !process.env.CREATOR_TREASURY_ADDRESS)) {
    throw new Error("Production-like Sepolia deployment requires WLD_TOKEN_ADDRESS and CREATOR_TREASURY_ADDRESS; the 20% development share defaults to ADMIN_SAFE_ADDRESS.");
  }
  if (!ethers.isAddress(developmentTreasury) || !ethers.isAddress(creatorTreasury)) {
    throw new Error("Development and creator treasury addresses must be valid EVM addresses.");
  }
  if (process.env.REQUIRE_ADMIN_SAFE_ADDRESS === "true") {
    if (developmentTreasury.toLowerCase() !== adminSafeAddress.toLowerCase()) {
      throw new Error("The 20% development/operations destination must be the configured 2-of-3 ADMIN_SAFE_ADDRESS.");
    }
    if (creatorTreasury.toLowerCase() === developmentTreasury.toLowerCase()) {
      throw new Error("The 10% creator destination must remain separate from the 20% Safe operations treasury.");
    }
  }

  const price = ethers.parseUnits("1", 18);
  const productionRate = ethers.parseUnits("1", 18);
  const seasonDelay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "345600");
  if (seasonDelay < 259200n + 3600n) throw new Error("SEASON_START_DELAY_SECONDS must be at least 3 days plus 1 hour, so the full presale can be configured.");
  const schedule = parsePrizeSchedule();
  const maxWinners = schedule.length;
  if (maxWinners !== 30 || (process.env.MAX_WINNERS && Number(process.env.MAX_WINNERS) !== 30)) {
    throw new Error("WORLD COLONIES uses the approved fixed top-30 prize ranking; MAX_WINNERS must be 30.");
  }

  const manager = await deployContract("SeasonManager", [deployer.address]);
  const seasonStart = BigInt(await manager.gameTimestamp()) + seasonDelay;

  console.log("Deploying WORLD COLONIES seasonal core to World Chain Sepolia", {
    chainId,
    deployer: deployer.address,
    adminOwner: adminSafeAddress || deployer.address,
    adminSafeConfigured: Boolean(adminSafeAddress),
    wld,
    landPriceWld: "1",
    productionTokensPerLandPerHour: "1",
    seasonStart: seasonStart.toString(),
    maxWinners,
    prizeScheduleBps: schedule
  });
  const seasonTx = await manager.createSeason("WORLD COLONIES Season 1", "WC-S1", seasonStart);
  await seasonTx.wait();
  const seasonId = await manager.seasonCount();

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
  await (await land.setSeasonClock(await manager.getAddress())).wait();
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

  const production = await deployContract("ProductionEngine", [
    await land.getAddress(),
    await manager.getAddress(),
    seasonId,
    productionRate
  ]);
  await (await manager.setSeasonModule(seasonId, await production.getAddress(), true, false)).wait();
  await (await manager.setSeasonBurner(seasonId, await production.getAddress(), true)).wait();
  await (await ranking.setProductionEngine(await production.getAddress())).wait();

  const forceAllocation = await deployContract("ForceAllocationEngine", [
    deployer.address,
    await land.getAddress(),
    await manager.getAddress(),
    seasonId
  ]);
  await (await manager.setSeasonModule(seasonId, await forceAllocation.getAddress(), false, true)).wait();

  const avatarShop = await deployContract("AvatarShop", [deployer.address, wld, await manager.getAddress()]);
  const avatarPriceRaw = process.env.AVATAR_PRICE_WLD;
  const avatarRevenueRecipient = process.env.AVATAR_REVENUE_RECIPIENT || "";
  if (avatarPriceRaw) {
    const avatarPrice = ethers.parseUnits(avatarPriceRaw, 18);
    await (await avatarShop.setAvatarPrice(avatarPrice)).wait();
  }
  if (avatarRevenueRecipient) {
    if (!ethers.isAddress(avatarRevenueRecipient)) throw new Error("AVATAR_REVENUE_RECIPIENT must be a valid EVM address.");
    await (await avatarShop.setRevenueRecipient(avatarRevenueRecipient)).wait();
  }

  const shieldEngine = await deployContract("ShieldEngine", [
    deployer.address,
    await land.getAddress(),
    await manager.getAddress(),
    seasonId
  ]);
  await (await manager.setSeasonBurner(seasonId, await shieldEngine.getAddress(), true)).wait();

  const attackBoostEngine = await deployContract("AttackBoostEngine", [deployer.address, await manager.getAddress()]);

  const combat = await deployContract("CombatEngine", [
    await land.getAddress(),
    await manager.getAddress(),
    await production.getAddress(),
    (await manager.seasons(seasonId)).token,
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

  const objectiveEngine = await deployContract("ObjectiveEngine", [
    deployer.address,
    await land.getAddress(),
    await manager.getAddress(),
    await production.getAddress(),
    await shieldEngine.getAddress(),
    await attackBoostEngine.getAddress(),
    seasonId
  ]);
  const eventRegistry = await deployContract("SeasonEventRegistry", [
    deployer.address,
    await manager.getAddress(),
    seasonId
  ]);
  await (await combat.setObjectiveEngine(await objectiveEngine.getAddress())).wait();
  await (await objectiveEngine.setCombatEngine(await combat.getAddress())).wait();
  await (await land.setRewardEngine(await objectiveEngine.getAddress())).wait();
  await (await production.setObjectiveEngine(await objectiveEngine.getAddress())).wait();
  await (await shieldEngine.setRewardModule(await objectiveEngine.getAddress(), true)).wait();
  await (await attackBoostEngine.setRewardModule(await objectiveEngine.getAddress(), true)).wait();
  await (await manager.setSeasonClosureModules(seasonId, await production.getAddress(), await ranking.getAddress(), await vault.getAddress())).wait();

  const avatarSalesConfigured = Boolean(avatarPriceRaw && avatarRevenueRecipient);
  if (avatarSalesConfigured) await (await avatarShop.enableSales()).wait();

  if (adminSafeAddress && adminSafeAddress.toLowerCase() !== deployer.address.toLowerCase()) {
    const ownableContracts = [manager, vault, land, sale, forceAllocation, avatarShop, shieldEngine, attackBoostEngine, objectiveEngine, eventRegistry];
    for (const contract of ownableContracts) {
      await (await contract.transferOwnership(adminSafeAddress)).wait();
    }
  }

  const addresses = {
    network: network.name,
    chainId,
    deployer: deployer.address,
    adminOwner: adminSafeAddress || deployer.address,
    developmentTreasury,
    creatorTreasury,
    wld,
    mockWldAddress,
    seasonId: seasonId.toString(),
    seasonStart: seasonStart.toString(),
    seasonDurationSeconds: 15 * 24 * 60 * 60,
    deploymentBlock,
    landNFT: await land.getAddress(),
    landSale: await sale.getAddress(),
    seasonManager: await manager.getAddress(),
    seasonToken: (await manager.seasons(seasonId)).token,
    productionEngine: await production.getAddress(),
    forceAllocationEngine: await forceAllocation.getAddress(),
    rankingEngine: await ranking.getAddress(),
    prizeVault: await vault.getAddress(),
    avatarShop: await avatarShop.getAddress(),
    shieldEngine: await shieldEngine.getAddress(),
    attackBoostEngine: await attackBoostEngine.getAddress(),
    objectiveEngine: await objectiveEngine.getAddress(),
    eventRegistry: await eventRegistry.getAddress(),
    avatarPriceWld: avatarPriceRaw || null,
    avatarRevenueRecipient: avatarRevenueRecipient || null,
    avatarSalesStatus: avatarSalesConfigured ? "ENABLED" : "DISABLED: configure AVATAR_PRICE_WLD and AVATAR_REVENUE_RECIPIENT",
    combatEngine: await combat.getAddress(),
    combatStatus: "DEPLOYED: deterministic immediate combat; avatars are consumed per attack",
    saleStatus: "NOT STARTED: startSale() must be called only after configuration review",
    provisionalParameters: {
      landPriceWld: "1",
      tokensPerLandPerHour: "1",
      prizeScheduleBps: schedule,
      maxWinners
    }
  };

  console.log(JSON.stringify(addresses, null, 2));
  console.log("Deployment is intentionally not production-ready: combat modules are deployed, avatar sales and land sales remain disabled until explicit configuration and review; mainnet is blocked.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
