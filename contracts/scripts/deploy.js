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
      "MAINNET BLOCKED: WORLD COLONIES is not audited; the approved 30-place prize schedule and tie allocation require CI verification and independent audit. " +
      "Do not deploy or accept real WLD."
    );
  }
  if (chainId !== 4801) {
    throw new Error(`Unsupported chain ID ${chainId}. This script only deploys to World Chain Sepolia (4801).`);
  }

  // Validate all local configuration before broadcasting any deployment transaction.
  // Administrative control must be a 2-of-3 Safe before any deployment is broadcast.
  const adminMultisigAddress = process.env.ADMIN_MULTISIG_ADDRESS;
  if (!adminMultisigAddress || !ethers.isAddress(adminMultisigAddress)) {
    throw new Error("ADMIN_MULTISIG_ADDRESS is required: configure the user's 2-of-3 Safe before deploying.");
  }
  const multisigCode = await ethers.provider.getCode(adminMultisigAddress);
  if (multisigCode === "0x") throw new Error("ADMIN_MULTISIG_ADDRESS has no contract code.");
  const safe = new ethers.Contract(adminMultisigAddress, [
    "function getOwners() view returns(address[])",
    "function getThreshold() view returns(uint256)",
    "function VERSION() view returns(string)",
    "function getModulesPaginated(address,uint256) view returns(address[],address)"
  ], ethers.provider);
  let safeOwners, safeThreshold, safeVersion, safeModules;
  try {
    [safeOwners, safeThreshold, safeVersion] = await Promise.all([
      safe.getOwners(), safe.getThreshold(), safe.VERSION()
    ]);
    [safeModules] = await safe.getModulesPaginated("0x0000000000000000000000000000000000000001", 10);
  } catch (_) {
    throw new Error("ADMIN_MULTISIG_ADDRESS is not a compatible Safe multisig contract.");
  }
  if (
    safeOwners.length !== 3 ||
    new Set(safeOwners.map(owner => owner.toLowerCase())).size !== 3 ||
    BigInt(safeThreshold) !== 2n ||
    safeModules.length !== 0
  ) {
    throw new Error("The administrative Safe must have exactly 3 distinct owners, threshold 2, and no enabled modules.");
  }

  const schedule = parsePrizeSchedule();
  const maxWinners = Number(process.env.MAX_WINNERS || 30);
  if (!Number.isInteger(maxWinners) || maxWinners !== 30 || schedule.length !== 30) {
    throw new Error("MAX_WINNERS must be 30 and the prize schedule must contain exactly 30 positions.");
  }

  const developmentTreasury = process.env.DEVELOPMENT_TREASURY_ADDRESS || deployer.address;
  const creatorTreasury = process.env.CREATOR_TREASURY_ADDRESS || deployer.address;
  if (!ethers.isAddress(developmentTreasury) || !ethers.isAddress(creatorTreasury)) {
    throw new Error("Development and creator treasury addresses must be valid EVM addresses.");
  }

  const price = ethers.parseUnits(process.env.LAND_PRICE_WLD || "10", 18);
  const productionRate = ethers.parseUnits(process.env.TOKENS_PER_LAND_PER_HOUR || "10", 18);
  const seasonDelay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "86400");
  if (seasonDelay < 3600n) throw new Error("SEASON_START_DELAY_SECONDS must be at least 3600.");

  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  let wld;
  let mockWldAddress = null;
  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }

  const latest = await ethers.provider.getBlock("latest");
  const seasonStart = BigInt(latest.timestamp) + seasonDelay;

  console.log("Deploying WORLD COLONIES seasonal core to World Chain Sepolia", {
    chainId,
    deployer: deployer.address,
    adminMultisig: adminMultisigAddress,
    safeVersion,
    wld,
    landPriceWld: process.env.LAND_PRICE_WLD || "10",
    productionTokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "10",
    seasonStart: seasonStart.toString(),
    maxWinners,
    prizeScheduleBps: schedule
  });

  const manager = await deployContract("SeasonManager", [deployer.address]);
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

  const registry = await deployContract("PlayerRegistry", [adminMultisigAddress]);

  const land = await deployContract("SeasonalLandNFT", [deployer.address]);
  await (await land.setPlayerRegistry(await registry.getAddress())).wait();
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
  await (await avatarNFT.setPlayerRegistry(await registry.getAddress())).wait();
  const avatarSale = await deployContract("CombatAvatarSale", [
    deployer.address,
    wld,
    await avatarNFT.getAddress(),
    await manager.getAddress(),
    await vault.getAddress(),
    developmentTreasury,
    creatorTreasury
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

  const progression = await deployContract("LandProgression", [
    await land.getAddress(),
    await manager.getAddress(),
    (await manager.seasons(seasonId)).token,
    seasonId,
    deployer.address,
    ethers.ZeroAddress
  ]);
  await (await manager.setSeasonModule(seasonId, await progression.getAddress(), false, true)).wait();

  const adminAssets = await deployContract("AdminAssetController", [
    deployer.address,
    await registry.getAddress(),
    await land.getAddress(),
    await avatarNFT.getAddress(),
    seasonId,
    await progression.getAddress()
  ]);
  await (await land.setAdminController(await adminAssets.getAddress())).wait();
  await (await avatarNFT.setAdminController(await adminAssets.getAddress())).wait();
  await (await progression.setAdminController(await adminAssets.getAddress())).wait();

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

  const controllerAddress = await adminAssets.getAddress();
  const [registryOwner, controllerOwner, landController, avatarController, progressionController] = await Promise.all([
    registry.owner(), adminAssets.owner(), land.adminController(), avatarNFT.adminController(), progression.adminController()
  ]);
  if (registryOwner.toLowerCase() !== adminMultisigAddress.toLowerCase() || controllerOwner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error("PlayerRegistry must be Safe-owned and the temporary grant controller must remain with the deployer until final ownership transfer.");
  }
  if ([landController, avatarController, progressionController].some(controller => controller.toLowerCase() !== controllerAddress.toLowerCase())) {
    throw new Error("The NFT and progression admin controllers are not wired consistently.");
  }

  // Transfer every Ownable administrative surface to the verified Safe only after setup is complete.
  const ownableContracts = [manager, vault, land, sale, avatarNFT, avatarSale, progression, adminAssets];
  for (const contract of ownableContracts) {
    await (await contract.transferOwnership(adminMultisigAddress)).wait();
    if ((await contract.owner()).toLowerCase() !== adminMultisigAddress.toLowerCase()) {
      throw new Error("Could not verify Safe ownership transfer for " + await contract.getAddress());
    }
  }

  const [finalRegistryOwner, finalControllerOwner, finalProgressionOwner] = await Promise.all([
    registry.owner(), adminAssets.owner(), progression.owner()
  ]);
  if ([finalRegistryOwner, finalControllerOwner, finalProgressionOwner].some(owner => owner.toLowerCase() !== adminMultisigAddress.toLowerCase())) {
    throw new Error("Registry, grant controller and progression must all finish under the verified Safe.");
  }

  const addresses = {
    network: network.name,
    chainId,
    deployer: deployer.address,
    adminMultisig: adminMultisigAddress,
    adminThreshold: "2-of-3",
    wld,
    mockWldAddress,
    seasonId: seasonId.toString(),
    seasonStart: seasonStart.toString(),
    seasonDurationSeconds: 15 * 24 * 60 * 60,
    deploymentBlock,
    playerRegistry: await registry.getAddress(),
    adminAssetController: await adminAssets.getAddress(),
    landNFT: await land.getAddress(),
    landSale: await sale.getAddress(),
    combatAvatarNFT: await avatarNFT.getAddress(),
    combatAvatarSale: await avatarSale.getAddress(),
    avatarPriceWld: "2.5",
    seasonManager: await manager.getAddress(),
    seasonToken: (await manager.seasons(seasonId)).token,
    productionEngine: await production.getAddress(),
    rankingEngine: await ranking.getAddress(),
    prizeVault: await vault.getAddress(),
    combatEngine: await combat.getAddress(),
    landProgression: await progression.getAddress(),
    combatStatus: "DEPLOYED TO SEPOLIA; deterministic combat is active only during the configured season window",
    landSaleStatus: "NOT STARTED: startSale() must be called only after configuration review",
    avatarSaleStatus: "NOT STARTED: startSale() must be called only after configuration review",
    provisionalParameters: {
      landPriceWld: process.env.LAND_PRICE_WLD || "10",
      tokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "10",
      prizeScheduleBps: schedule,
      maxWinners
    }
  };

  console.log(JSON.stringify(addresses, null, 2));
  console.log("Deployment is incomplete by design: both sales remain paused/not started; no mainnet deployment.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
