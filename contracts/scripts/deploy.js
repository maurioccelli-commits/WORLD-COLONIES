const { ethers } = require("hardhat");
const fs = require("node:fs");
const path = require("node:path");
const { validateAdminOwner } = require("./admin-owner-validation");

const WORLDCHAIN_V4_MAINNET = {
  poolManager: "0xb1860d529182ac3bc1f51fa2abd56662b7d13f33",
  positionManager: "0xc585e0f504613b5fbf874f21af14c65260fb41fa",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3"
};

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
function mainnetEconomicValue(name, fallback, chainId) {
  const configured = process.env[name];
  if (chainId === 480 && !configured) {
    throw new Error(name + " must be explicitly configured before World Chain Mainnet deployment.");
  }
  return configured || fallback;
}

function parseConsumableRevenueSplit(chainId) {
  const names = ["CONSUMABLE_PRIZE_BPS", "CONSUMABLE_DEVELOPMENT_BPS", "CONSUMABLE_CREATOR_BPS", "CONSUMABLE_LIQUIDITY_BPS"];
  const defaults = [7250, 1250, 1000, 500];
  const values = names.map((name, index) => {
    const raw = process.env[name];
    if (chainId === 480 && raw === undefined) throw new Error(name + " must be explicitly configured before World Chain Mainnet deployment.");
    const value = raw === undefined ? defaults[index] : Number(raw);
    if (!Number.isInteger(value) || value < 0) throw new Error(name + " must be a non-negative integer basis-point value.");
    return value;
  });
  const approved = [7250, 1250, 1000, 500];
  if (values.some((value, index) => value !== approved[index])) {
    throw new Error("Consumables revenue split must exactly match the approved 72.5/12.5/10/5 distribution.");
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
  const landPriceWld = mainnetEconomicValue("LAND_PRICE_WLD", "1", chainId);
  const avatarPriceWld = mainnetEconomicValue("COMBAT_AVATAR_PRICE_WLD", "2.5", chainId);
  const attackBoostPriceWld = mainnetEconomicValue("ATTACK_BOOST_PRICE_WLD", "0.05", chainId);
  const shieldPriceWld = mainnetEconomicValue("SHIELD_PRICE_WLD", "0.05", chainId);
  const consumableRevenueSplit = parseConsumableRevenueSplit(chainId);

  const localWorldChainMainnetFork = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true" && network.name === "hardhat" && chainId === 480;
  const localWorldChainSepoliaFork = process.env.HARDHAT_FORK_WORLDCHAIN_SEPOLIA === "true" && network.name === "hardhat" && chainId === 4801;
  const localWorldChainFork = localWorldChainMainnetFork || localWorldChainSepoliaFork;
  const publicWorldChainMainnet = chainId === 480 && !localWorldChainMainnetFork;
  if (publicWorldChainMainnet) {
    if (process.env.ALLOW_WORLDCHAIN_MAINNET_DEPLOYMENT !== "YES" ||
        process.env.WORLDCHAIN_MAINNET_DEPLOYMENT_CONFIRMATION !== "WORLD-COLONIES-REAL-SEASON") {
      throw new Error("MAINNET BLOCKED: set both explicit deployment confirmations only after reviewing the live deployment plan.");
    }
    if (!process.env.ADMIN_OWNER_ADDRESS || !process.env.WLD_TOKEN_ADDRESS ||
        !process.env.DEVELOPMENT_TREASURY_ADDRESS || !process.env.CREATOR_TREASURY_ADDRESS) {
      throw new Error("Mainnet requires explicit ADMIN_OWNER_ADDRESS, official WLD_TOKEN_ADDRESS and both verified treasury addresses.");
    }
    if (process.env.REQUIRE_TREASURY_ADDRESSES !== "true") {
      throw new Error("Mainnet requires REQUIRE_TREASURY_ADDRESSES=true.");
    }
    if (process.env.DEPLOY_SEASON_LIQUIDITY_MANAGER !== "true") {
      throw new Error("Mainnet requires DEPLOY_SEASON_LIQUIDITY_MANAGER=true; sales must route the 5% reserve to SeasonLiquidityManager.");
    }
    if (!process.env.LIQUIDITY_CLY_MINT_CAP || !process.env.LIQUIDITY_CLY_MINT_AMOUNT) {
      throw new Error("Mainnet requires explicit LIQUIDITY_CLY_MINT_CAP and LIQUIDITY_CLY_MINT_AMOUNT approvals; no CLY cap or LP funding amount is guessed.");
    }
  }
  const expectedSepoliaChainId = Number(process.env.EXPECTED_SEPOLIA_CHAIN_ID || 4801);
  if (!localWorldChainFork && !publicWorldChainMainnet && (![4801, 11155111].includes(expectedSepoliaChainId) || chainId !== expectedSepoliaChainId)) {
    throw new Error(`Unsupported chain ID ${chainId}. Expected Sepolia chain ID ${expectedSepoliaChainId}.`);
  }

  // Contract owners may be EOAs, project Safes, or ERC-4337 Smart Accounts.
  // Mainnet simulations/deployments must explicitly state the expected owner type.
  if (process.env.REQUIRE_ADMIN_OWNER_ADDRESS === "true" && !process.env.ADMIN_OWNER_ADDRESS) {
    throw new Error("ADMIN_OWNER_ADDRESS is required for the Ethereum Sepolia deployment.");
  }
  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || deployer.address;
  const adminOwnerType = process.env.ADMIN_OWNER_TYPE || "auto";
  if (chainId === 480 && !process.env.ADMIN_OWNER_TYPE) {
    throw new Error("ADMIN_OWNER_TYPE must be explicit for World Chain Mainnet.");
  }
  const expectedSafeAddress = "0x9980305c44450fC469b307640F6861eCE6Ec2cA2";
  const expectedSafeSigner = "0xB8930000000000000000000000000000000096f8";
  if (publicWorldChainMainnet) {
    if (adminOwnerAddress.toLowerCase() !== expectedSafeAddress.toLowerCase() || adminOwnerType !== "safe") {
      throw new Error("Mainnet ADMIN_OWNER_ADDRESS must be the approved Safe contract and ADMIN_OWNER_TYPE=safe.");
    }
    if (!process.env.ADMIN_SAFE_SIGNER_ADDRESS ||
        process.env.ADMIN_SAFE_SIGNER_ADDRESS.toLowerCase() !== expectedSafeSigner.toLowerCase()) {
      throw new Error("ADMIN_SAFE_SIGNER_ADDRESS must explicitly match the approved MetaMask Safe signer.");
    }
  }
  const adminOwnerValidation = await validateAdminOwner({
    address: adminOwnerAddress, provider: ethers.provider, ethers, ownerType: adminOwnerType,
    expectedSafeOwner: publicWorldChainMainnet ? process.env.ADMIN_SAFE_SIGNER_ADDRESS : undefined
  });
  console.log("Administrator owner validation:", adminOwnerValidation.type,
    adminOwnerValidation.codeHash || "EOA (no contract bytecode)");

  const schedule = parsePrizeSchedule();
  const maxWinners = Number(process.env.MAX_WINNERS || 100);
  if (!Number.isInteger(maxWinners) || maxWinners !== 100 || schedule.length !== 100) {
    throw new Error("MAX_WINNERS must be 100 and the prize schedule must contain exactly 100 positions.");
  }

  const requireTreasuryAddresses = process.env.REQUIRE_TREASURY_ADDRESSES === "true";
  if (requireTreasuryAddresses && (!process.env.DEVELOPMENT_TREASURY_ADDRESS || !process.env.CREATOR_TREASURY_ADDRESS)) {
    throw new Error("DEVELOPMENT_TREASURY_ADDRESS and CREATOR_TREASURY_ADDRESS are required for this deployment.");
  }
  const developmentTreasury = process.env.DEVELOPMENT_TREASURY_ADDRESS || deployer.address;
  const creatorTreasury = process.env.CREATOR_TREASURY_ADDRESS || deployer.address;
  if (!ethers.isAddress(developmentTreasury) || !ethers.isAddress(creatorTreasury) ||
      developmentTreasury === ethers.ZeroAddress || creatorTreasury === ethers.ZeroAddress) {
    throw new Error("Development and creator treasury addresses must be valid EVM addresses.");
  }

  const price = ethers.parseUnits(landPriceWld, 18);
  const productionRate = ethers.parseUnits(process.env.TOKENS_PER_LAND_PER_HOUR || "1", 18);
  if (publicWorldChainMainnet && (!process.env.LAND_PRESALE_DURATION_SECONDS || !process.env.SEASON_DURATION_DAYS)) {
    throw new Error("Mainnet requires explicit LAND_PRESALE_DURATION_SECONDS and SEASON_DURATION_DAYS for Season 1.");
  }
  const landPresaleDurationSeconds = BigInt(process.env.LAND_PRESALE_DURATION_SECONDS || "86400");
  const defaultPresaleDurationSeconds = 86400n; // First-season presale example; each season remains configurable.
  const configurationLeadSeconds = landPresaleDurationSeconds > defaultPresaleDurationSeconds ? landPresaleDurationSeconds : defaultPresaleDurationSeconds;
  const minimumSetupLeadSeconds = BigInt(process.env.MIN_SEASON_SETUP_LEAD_SECONDS || "3600");
  const defaultSeasonDelay = (configurationLeadSeconds + minimumSetupLeadSeconds).toString();
  const seasonDelay = BigInt(process.env.SEASON_START_DELAY_SECONDS || defaultSeasonDelay);
  const seasonDurationDays = BigInt(process.env.SEASON_DURATION_DAYS || "3");
  if (landPresaleDurationSeconds < 0n || landPresaleDurationSeconds > 0xffffffffffffffffn) throw new Error("LAND_PRESALE_DURATION_SECONDS must be a non-negative uint64.");
  if (minimumSetupLeadSeconds < 900n) throw new Error("MIN_SEASON_SETUP_LEAD_SECONDS must be at least 900 seconds.");
  if (seasonDurationDays <= 0n || seasonDurationDays > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("SEASON_DURATION_DAYS must be a positive safe integer.");
  if (seasonDelay < configurationLeadSeconds + minimumSetupLeadSeconds) {
    throw new Error("SEASON_START_DELAY_SECONDS must cover the larger of the configured and default parcel presale durations plus the setup lead time.");
  }

  const simulationStartBlock = await ethers.provider.getBlockNumber();
  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  if (publicWorldChainMainnet && !wldAddress) throw new Error("Refusing to deploy MockWLD on World Chain Mainnet.");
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

  console.log("Deploying WORLD COLONIES seasonal core to", localWorldChainMainnetFork
    ? "LOCAL World Chain Mainnet fork (no public transactions)"
    : localWorldChainSepoliaFork
      ? "LOCAL World Chain Sepolia fork (no public transactions)"
      : publicWorldChainMainnet
      ? "World Chain Mainnet (explicitly authorized deployment)"
      : (chainId === 11155111 ? "Ethereum Sepolia" : "World Chain Sepolia"), {
    chainId,
    deployer: deployer.address,
    adminOwner: adminOwnerAddress,

    wld,
    landPriceWld,
    productionTokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "1",
    seasonStart: seasonStart.toString(),
    maxWinners,
    prizeScheduleBps: schedule
  });

  const manager = await deployContract("SeasonManager", [deployer.address]);
  const seasonTx = await manager["createSeason(string,string,uint64,uint64)"]("WORLD COLONIES Season 1", "WC-S1", seasonStart, seasonDurationDays);
  await seasonTx.wait();
  // createSeason deploys the season-specific ERC-20 internally; keep its cost separate
  // from the reusable game contracts and their configuration transactions.
  const seasonTokenCreationTxHash = seasonTx.hash.toLowerCase();
  const seasonId = await manager.seasonCount();
  await (await manager.setSeasonPrices(seasonId, ethers.parseEther(landPriceWld), ethers.parseEther(avatarPriceWld), ethers.parseEther(shieldPriceWld), ethers.parseEther(attackBoostPriceWld))).wait();
  await (await manager.setLandPresaleDuration(seasonId, landPresaleDurationSeconds)).wait();
  const [configuredSeason, configuredDays, configuredLandPrice, configuredAvatarPrice, configuredShieldPrice, configuredBoostPrice, configuredPresale] = await Promise.all([
    manager.seasons(seasonId), manager.durationDaysOf(seasonId), manager.landPriceOf(seasonId),
    manager.avatarPriceOf(seasonId), manager.shieldPriceOf(seasonId), manager.attackBoostPriceOf(seasonId),
    manager.landPresaleDurationOf(seasonId)
  ]);
  if (BigInt(configuredDays) !== seasonDurationDays ||
      BigInt(configuredSeason.endTime) - BigInt(configuredSeason.startTime) !== seasonDurationDays * 86400n ||
      BigInt(configuredLandPrice) !== ethers.parseEther(landPriceWld) ||
      BigInt(configuredAvatarPrice) !== ethers.parseEther(avatarPriceWld) ||
      BigInt(configuredShieldPrice) !== ethers.parseEther(shieldPriceWld) ||
      BigInt(configuredBoostPrice) !== ethers.parseEther(attackBoostPriceWld) ||
      BigInt(configuredPresale) !== landPresaleDurationSeconds) {
    throw new Error("On-chain season duration, presale or one of the four configured prices failed verification.");
  }

  // Ranking is calculated by the external event indexer. The vault stores only
  // a reviewed Merkle root and pays each winner against an individual proof.
  const vault = await deployContract("MerklePrizeVault", [
    deployer.address,
    wld,
    await manager.getAddress()
  ]);

  const registry = await deployContract("PlayerRegistry", [adminOwnerAddress]);

  const land = await deployContract("SeasonalLandNFT", [deployer.address]);
  await (await land.configureSeasonIdentity(seasonId)).wait();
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
  await (await avatarNFT.configureSeasonIdentity(seasonId)).wait();
  await (await manager.setSeasonAvatarNFT(seasonId, await avatarNFT.getAddress())).wait();
  await (await avatarNFT.setPlayerRegistry(await registry.getAddress())).wait();
  const avatarSale = await deployContract("CombatAvatarSale", [
    deployer.address,
    wld,
    await avatarNFT.getAddress(),
    await manager.getAddress(),
    await vault.getAddress(),
    developmentTreasury,
    creatorTreasury,
    ethers.parseEther(avatarPriceWld)
  ]);
  await (await vault.setSaleAuthorization(await avatarSale.getAddress(), true)).wait();
  await (await avatarNFT.setSale(await avatarSale.getAddress())).wait();

  const consumables = await deployContract("CombatConsumables", [
    deployer.address, wld, await land.getAddress(), await manager.getAddress(), await vault.getAddress(),
    developmentTreasury, creatorTreasury, seasonId,
    ethers.parseEther(shieldPriceWld),
    ethers.parseEther(attackBoostPriceWld),
    ...consumableRevenueSplit
  ]);

  let liquidityTreasuryAddress = process.env.LIQUIDITY_TREASURY_ADDRESS || "";
  let liquidityManager = null;
  const deploySeasonLiquidityManager =
    localWorldChainMainnetFork || process.env.DEPLOY_SEASON_LIQUIDITY_MANAGER === "true";
  if (deploySeasonLiquidityManager && liquidityTreasuryAddress) {
    throw new Error("Do not combine DEPLOY_SEASON_LIQUIDITY_MANAGER with LIQUIDITY_TREASURY_ADDRESS.");
  }
  if (deploySeasonLiquidityManager) {
    if (![480, 4801].includes(chainId)) {
      throw new Error("SeasonLiquidityManager is supported only on World Chain mainnet or World Chain Sepolia.");
    }
    const poolManagerAddress = process.env.UNISWAP_V4_POOL_MANAGER_ADDRESS ||
      (chainId === 480 ? WORLDCHAIN_V4_MAINNET.poolManager : "");
    const positionManagerAddress = process.env.UNISWAP_V4_POSITION_MANAGER_ADDRESS ||
      (chainId === 480 ? WORLDCHAIN_V4_MAINNET.positionManager : "");
    const permit2Address = process.env.PERMIT2_ADDRESS ||
      (chainId === 480 ? WORLDCHAIN_V4_MAINNET.permit2 : "");
    for (const [name, address] of [
      ["UNISWAP_V4_POOL_MANAGER_ADDRESS", poolManagerAddress],
      ["UNISWAP_V4_POSITION_MANAGER_ADDRESS", positionManagerAddress],
      ["PERMIT2_ADDRESS", permit2Address]
    ]) {
      if (!ethers.isAddress(address) || (await ethers.provider.getCode(address)) === "0x") {
        throw new Error(name + " must be a deployed contract on the selected World Chain network.");
      }
    }
    liquidityManager = await deployContract("SeasonLiquidityManager", [
      deployer.address,
      wld,
      (await manager.seasons(seasonId)).token,
      await manager.getAddress(),
      seasonId,
      poolManagerAddress,
      positionManagerAddress,
      permit2Address
    ]);
    liquidityTreasuryAddress = await liquidityManager.getAddress();
  }
  let liquidityClyMintCap = 0n;
  let liquidityClyMintAmount = 0n;
  if (publicWorldChainMainnet) {
    liquidityClyMintCap = ethers.parseEther(process.env.LIQUIDITY_CLY_MINT_CAP);
    liquidityClyMintAmount = ethers.parseEther(process.env.LIQUIDITY_CLY_MINT_AMOUNT);
    if (liquidityClyMintCap <= 0n || liquidityClyMintAmount <= 0n || liquidityClyMintAmount > liquidityClyMintCap) {
      throw new Error("LIQUIDITY_CLY_MINT_AMOUNT must be positive and no greater than the approved LIQUIDITY_CLY_MINT_CAP.");
    }
  }
  if (liquidityTreasuryAddress) {
    if (!ethers.isAddress(liquidityTreasuryAddress) || (await ethers.provider.getCode(liquidityTreasuryAddress)) === "0x") {
      throw new Error("LIQUIDITY_TREASURY_ADDRESS debe ser un contrato válido.");
    }
    if (liquidityManager) await (await liquidityManager.setParcelSale(await sale.getAddress())).wait();
    await (await sale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    await (await avatarSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    await (await consumables.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
  }
  if (publicWorldChainMainnet) {
    if (!liquidityManager || liquidityTreasuryAddress.toLowerCase() !== (await liquidityManager.getAddress()).toLowerCase()) {
      throw new Error("Mainnet liquidity treasury must be the SeasonLiquidityManager deployed for this season.");
    }
    await (await manager.configureLiquidityTreasury(seasonId, liquidityTreasuryAddress, liquidityClyMintCap)).wait();
    await (await manager.mintLiquidityTreasury(seasonId, liquidityClyMintAmount)).wait();
    const seasonTokenAddress = (await manager.seasons(seasonId)).token;
    const seasonToken = await ethers.getContractAt("SeasonToken", seasonTokenAddress);
    const [configuredTreasury, configuredCap, mintedAmount] = await Promise.all([
      seasonToken.liquidityTreasury(), seasonToken.liquidityMintCap(), seasonToken.liquidityMinted()
    ]);
    if (configuredTreasury.toLowerCase() !== liquidityTreasuryAddress.toLowerCase() ||
        BigInt(configuredCap) !== liquidityClyMintCap || BigInt(mintedAmount) !== liquidityClyMintAmount) {
      throw new Error("The CLY liquidity treasury, cap or minted amount failed on-chain verification.");
    }
  }

  const production = await deployContract("ProductionEngine", [
    await land.getAddress(),
    await manager.getAddress(),
    seasonId,
    productionRate
  ]);
  await (await manager.setSeasonModule(seasonId, await production.getAddress(), true, false)).wait();
  await (await manager.setSeasonClosureModules(seasonId, await production.getAddress(), await vault.getAddress())).wait();

  // Every deployment includes the season's immutable event calendar. It is
  // bound before ownership is transferred, and its authority follows manager.owner().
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
  await (await production.setLandProgression(await progression.getAddress())).wait();
  await (await progression.setProductionEngine(await production.getAddress())).wait();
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
  await (await vault.setSaleAuthorization(await consumables.getAddress(), true)).wait();
  await (await consumables.setCombatEngine(await combat.getAddress())).wait();
  await (await combat.setConsumables(await consumables.getAddress())).wait();

  const controllerAddress = await adminAssets.getAddress();
  const [registryOwner, controllerOwner, landController, avatarController, progressionController] = await Promise.all([
    registry.owner(), adminAssets.owner(), land.adminController(), avatarNFT.adminController(), progression.adminController()
  ]);
  if (registryOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() || controllerOwner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error("PlayerRegistry must belong to ADMIN_OWNER_ADDRESS and the temporary grant controller must remain with the deployer until final ownership transfer.");
  }
  if ([landController, avatarController, progressionController].some(controller => controller.toLowerCase() !== controllerAddress.toLowerCase())) {
    throw new Error("The NFT and progression admin controllers are not wired consistently.");
  }

  // Transfer every Ownable administrative surface to ADMIN_OWNER_ADDRESS only after setup is complete.
  const ownableContracts = [
    manager, vault, land, sale, avatarNFT, avatarSale, consumables, progression, adminAssets,
    ...(liquidityManager ? [liquidityManager] : [])
  ];
  for (const contract of ownableContracts) {
    await (await contract.transferOwnership(adminOwnerAddress)).wait();
    if ((await contract.owner()).toLowerCase() !== adminOwnerAddress.toLowerCase()) {
      throw new Error("Could not verify administrative ownership transfer for " + await contract.getAddress());
    }
  }

  const [finalRegistryOwner, finalControllerOwner, finalProgressionOwner] = await Promise.all([
    registry.owner(), adminAssets.owner(), progression.owner()
  ]);
  if ([finalRegistryOwner, finalControllerOwner, finalProgressionOwner].some(owner => owner.toLowerCase() !== adminOwnerAddress.toLowerCase())) {
    throw new Error("Registry, grant controller and progression must all finish under ADMIN_OWNER_ADDRESS.");
  }

  const addresses = {
    network: network.name,
    chainId,
    deployer: deployer.address,
    adminOwner: adminOwnerAddress,
    adminMode: (await ethers.provider.getCode(adminOwnerAddress)) === "0x" ? "single-owner" : "smart-account-owner",
    wld,
    mockWldAddress,
    seasonId: seasonId.toString(),
    seasonStart: seasonStart.toString(),
    seasonDurationSeconds: Number(seasonDurationDays * 86400n),
    landPresaleDurationSeconds: landPresaleDurationSeconds.toString(),
    pricesWld: { land: landPriceWld, avatar: avatarPriceWld, shield: shieldPriceWld, attackBoost: attackBoostPriceWld },
    deploymentBlock,
    playerRegistry: await registry.getAddress(),
    adminAssetController: await adminAssets.getAddress(),
    landNFT: await land.getAddress(),
    landSale: await sale.getAddress(),
    combatAvatarNFT: await avatarNFT.getAddress(),
    combatAvatarSale: await avatarSale.getAddress(),
    avatarPriceWld,
    seasonManager: await manager.getAddress(),
    seasonToken: (await manager.seasons(seasonId)).token,
    productionEngine: await production.getAddress(),
    seasonEventEngine: await eventEngine.getAddress(),
    rankingMode: "external-indexer-merkle",
    rankingEngine: ethers.ZeroAddress,
    prizeVault: await vault.getAddress(),
    combatEngine: await combat.getAddress(),
    combatConsumables: await consumables.getAddress(),
    seasonLiquidityManager: liquidityManager ? await liquidityManager.getAddress() : ethers.ZeroAddress,
    liquidityTreasury: liquidityTreasuryAddress || ethers.ZeroAddress,
    liquidityClyMintCap: liquidityClyMintCap.toString(),
    liquidityClyMintAmount: liquidityClyMintAmount.toString(),
    landProgression: await progression.getAddress(),
    combatStatus: `${localWorldChainMainnetFork ? "SIMULATED ON LOCAL WORLD CHAIN MAINNET FORK" : localWorldChainSepoliaFork ? "SIMULATED ON LOCAL WORLD CHAIN SEPOLIA FORK" : network.name === "hardhat" ? "SIMULATED ON LOCAL FORK" : chainId === 11155111 ? "DEPLOYED TO ETHEREUM SEPOLIA" : "DEPLOYED TO WORLD CHAIN SEPOLIA"}; deterministic combat is active only during the configured season window`,
    landSaleStatus: "NOT STARTED: startSale() must be called only after configuration review",
    avatarSaleStatus: "AUTOMATIC: opens at phase two when the AvatarSales module is configured and not paused",
    provisionalParameters: {
      landPriceWld,
      tokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "1",
      prizeScheduleBps: schedule,
      maxWinners
    }
  };

  const simulationEndBlock = await ethers.provider.getBlockNumber();
  const gasPriceOracleAddress = "0x420000000000000000000000000000000000000F";
  const l1BlockAddress = "0x4200000000000000000000000000000000000015";
  let liveWorldChainProvider = null;
  let nextBaseFeeWei = 0n;
  let lastMedianTip = 0n;
  let estimatedGasPriceWei = 0n;
  let operatorFeeScalar = 0n;
  let operatorFeeConstant = 0n;
  let gasOracle = null;

  if (localWorldChainFork) {
    const forkChainId = localWorldChainMainnetFork ? 480 : 4801;
    const forkRpcUrl = localWorldChainMainnetFork
      ? (process.env.WORLDCHAIN_MAINNET_FORK_URL || process.env.WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public")
      : (process.env.WORLDCHAIN_SEPOLIA_FORK_URL || process.env.WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public");
    liveWorldChainProvider = new ethers.JsonRpcProvider(forkRpcUrl, forkChainId);
    const feeHistory = await liveWorldChainProvider.send("eth_feeHistory", ["0xA", "latest", [50]]);
    nextBaseFeeWei = BigInt(feeHistory.baseFeePerGas[feeHistory.baseFeePerGas.length - 1]);
    lastMedianTip = BigInt(feeHistory.reward[feeHistory.reward.length - 1][0]);
    estimatedGasPriceWei = nextBaseFeeWei + lastMedianTip;

    gasOracle = new ethers.Contract(gasPriceOracleAddress, [
      "function getL1Fee(bytes) view returns (uint256)",
      "function getOperatorFee(uint256) view returns (uint256)"
    ], ethers.provider);
    const l1Block = new ethers.Contract(l1BlockAddress, [
      "function operatorFeeScalar() view returns (uint32)",
      "function operatorFeeConstant() view returns (uint64)"
    ], ethers.provider);
    try {
      [operatorFeeScalar, operatorFeeConstant] = await Promise.all([
        l1Block.operatorFeeScalar(),
        l1Block.operatorFeeConstant()
      ]);
    } catch (error) {
      throw new Error("Could not read World Chain operator-fee parameters from the L1Block predeploy: " + error.message);
    }
  }

  let transactionCount = 0;
  let totalGasUsed = 0n;
  let totalExecutionCostWei = 0n;
  let totalL1FeeWei = 0n;
  let totalOperatorFeeWei = 0n;
  const transactionFees = [];
  const feeBreakdown = {
    seasonTokenCreation: { transactionCount: 0, gasUsed: 0n, executionFeeWei: 0n, l1FeeWei: 0n, operatorFeeWei: 0n },
    gameContractsAndConfiguration: { transactionCount: 0, gasUsed: 0n, executionFeeWei: 0n, l1FeeWei: 0n, operatorFeeWei: 0n }
  };
  for (let blockNumber = simulationStartBlock + 1; blockNumber <= simulationEndBlock; blockNumber++) {
    const block = await ethers.provider.getBlock(blockNumber);
    if (!block) throw new Error("Could not read deployment simulation block " + blockNumber);
    for (const transactionHash of block.transactions) {
      const [receipt, transaction] = await Promise.all([
        ethers.provider.getTransactionReceipt(transactionHash),
        ethers.provider.getTransaction(transactionHash)
      ]);
      if (!receipt || receipt.status !== 1 || !transaction) throw new Error("Missing or failed deployment receipt/transaction: " + transactionHash);

      let executionFeeWei;
      let l1FeeWei = 0n;
      let operatorFeeWei = 0n;
      if (localWorldChainFork) {
        const unsignedTransaction = ethers.Transaction.from({
          type: transaction.type,
          chainId: transaction.chainId,
          nonce: transaction.nonce,
          gasLimit: transaction.gasLimit,
          to: transaction.to,
          value: transaction.value,
          data: transaction.data,
          accessList: transaction.accessList,
          gasPrice: transaction.gasPrice,
          maxFeePerGas: transaction.maxFeePerGas,
          maxPriorityFeePerGas: transaction.maxPriorityFeePerGas
        });
        [l1FeeWei, operatorFeeWei] = await Promise.all([
          gasOracle.getL1Fee(unsignedTransaction.unsignedSerialized),
          gasOracle.getOperatorFee(receipt.gasUsed)
        ]);
        executionFeeWei = receipt.gasUsed * estimatedGasPriceWei;
      } else {
        executionFeeWei = receipt.gasUsed * (receipt.gasPrice ?? receipt.effectiveGasPrice ?? 0n);
      }

      const category = transactionHash.toLowerCase() === seasonTokenCreationTxHash
        ? "seasonTokenCreation"
        : "gameContractsAndConfiguration";
      const categoryTotals = feeBreakdown[category];
      categoryTotals.transactionCount++;
      categoryTotals.gasUsed += receipt.gasUsed;
      categoryTotals.executionFeeWei += executionFeeWei;
      categoryTotals.l1FeeWei += l1FeeWei;
      categoryTotals.operatorFeeWei += operatorFeeWei;

      transactionCount++;
      totalGasUsed += receipt.gasUsed;
      totalExecutionCostWei += executionFeeWei;
      totalL1FeeWei += l1FeeWei;
      totalOperatorFeeWei += operatorFeeWei;
      transactionFees.push({
        hash: transactionHash,
        category,
        gasUsed: receipt.gasUsed.toString(),
        executionFeeWei: executionFeeWei.toString(),
        l1FeeWei: l1FeeWei.toString(),
        operatorFeeWei: operatorFeeWei.toString(),
        totalFeeWei: (executionFeeWei + l1FeeWei + operatorFeeWei).toString()
      });
    }
  }
  const totalEstimatedFeeWei = totalExecutionCostWei + totalL1FeeWei + totalOperatorFeeWei;
  const serializedFeeBreakdown = Object.fromEntries(
    Object.entries(feeBreakdown).map(([category, totals]) => {
      const executionFeeWei = totals.executionFeeWei;
      const l1FeeWei = totals.l1FeeWei;
      const operatorFeeWei = totals.operatorFeeWei;
      const totalFeeWei = executionFeeWei + l1FeeWei + operatorFeeWei;
      return [category, {
        transactionCount: totals.transactionCount,
        gasUsed: totals.gasUsed.toString(),
        executionFeeWei: executionFeeWei.toString(),
        l1FeeWei: l1FeeWei.toString(),
        operatorFeeWei: operatorFeeWei.toString(),
        totalFeeWei: totalFeeWei.toString(),
        totalFeeEth: ethers.formatEther(totalFeeWei)
      }];
    })
  );
  addresses.executionReport = {
    firstExecutionBlock: simulationStartBlock + 1,
    lastExecutionBlock: simulationEndBlock,
    transactionCount,
    totalGasUsed: totalGasUsed.toString(),
    feeSnapshot: {
      ...(localWorldChainFork ? {
        nextBaseFeeWei: nextBaseFeeWei.toString(),
        medianPriorityFeeWei: lastMedianTip.toString(),
        estimatedExecutionGasPriceWei: estimatedGasPriceWei.toString(),
        operatorFeeScalar: operatorFeeScalar.toString(),
        operatorFeeConstantWei: operatorFeeConstant.toString(),
        feeOracle: gasPriceOracleAddress,
        l1Block: l1BlockAddress
      } : { executionPricing: "actual local-fork receipt gasPrice; not repriced" })
    },
    totalExecutionCostWei: totalExecutionCostWei.toString(),
    totalExecutionCostEth: ethers.formatEther(totalExecutionCostWei),
    totalL1FeeWei: totalL1FeeWei.toString(),
    totalL1FeeEth: ethers.formatEther(totalL1FeeWei),
    totalOperatorFeeWei: totalOperatorFeeWei.toString(),
    totalOperatorFeeEth: ethers.formatEther(totalOperatorFeeWei),
    totalEstimatedFeeWei: totalEstimatedFeeWei.toString(),
    totalEstimatedFeeEth: ethers.formatEther(totalEstimatedFeeWei),
    feeBreakdown: serializedFeeBreakdown,
    transactionFees,
    note: localWorldChainFork
      ? `Contract deployments and configuration transactions were mined only inside a local Hardhat fork of World Chain ${localWorldChainMainnetFork ? "Mainnet" : "Sepolia"}. L1 data fees and operator fees were queried from the chain GasPriceOracle predeploy for every transaction; execution gas was repriced using live eth_feeHistory from the matching public network. The separate Uniswap v4 mock-token integration smoke test is reported independently and excluded from deployment fee totals. No signed transaction was broadcast to the public chain.`
      : "Ethereum Sepolia local-fork simulation report; this report does not estimate World Chain fees."
  };
  // Exercise the actual Uniswap v4 contracts on a local World Chain Mainnet fork.
  // This uses temporary mock ERC-20s and test-only parameters; it never touches live WLD/CLY or public chain state.
  if (localWorldChainMainnetFork) {
    const forkWld = await deployContract("MockWLD");
    const forkCly = await deployContract("MockSeasonLiquidityToken");
    const forkClock = await deployContract("MockSeasonLiquidityClock", [
      deployer.address,
      await forkCly.getAddress()
    ]);
    await (await forkClock.setActive(true)).wait();

    const forkLiquidity = await deployContract("SeasonLiquidityManager", [
      deployer.address,
      await forkWld.getAddress(),
      await forkCly.getAddress(),
      await forkClock.getAddress(),
      1,
      WORLDCHAIN_V4_MAINNET.poolManager,
      WORLDCHAIN_V4_MAINNET.positionManager,
      WORLDCHAIN_V4_MAINNET.permit2
    ]);
    // The broad tick range and the approved 20,000 CLY/WLD price require
    // more than 10 mock tokens for 1e18 liquidity. Keep this isolated fork
    // integration generously funded; these are not production capital values.
    const initialMockFunding = ethers.parseEther("200");
    await (await forkWld.mint(await forkLiquidity.getAddress(), initialMockFunding)).wait();
    await (await forkCly.configureLiquidityTreasury(await forkLiquidity.getAddress(), initialMockFunding)).wait();
    // Mark only this isolated mock funding as parcel-derived so the real pool guard remains exercised.
    await (await forkLiquidity.setParcelSale(deployer.address)).wait();
    await (await forkLiquidity.recordParcelLiquidity(initialMockFunding)).wait();

    const forkDeadline = BigInt((await ethers.provider.getBlock("latest")).timestamp + 3600);
    const forkWldAddress = (await forkWld.getAddress()).toLowerCase();
    const forkClyAddress = (await forkCly.getAddress()).toLowerCase();
    const forkExpectedSqrtPriceX96 = forkWldAddress < forkClyAddress
      ? 11204554194957227983746387645491n
      : 560227709747861399187319382n;
    await (await forkLiquidity.seedPool(
      3000, 60, -887220, 887220, forkExpectedSqrtPriceX96, ethers.parseEther("1"),
      initialMockFunding, initialMockFunding, forkDeadline
    )).wait();

    const forkPositionManager = new ethers.Contract(
      WORLDCHAIN_V4_MAINNET.positionManager,
      [
        "function ownerOf(uint256) view returns (address)",
        "function getPositionLiquidity(uint256) view returns (uint128)"
      ],
      ethers.provider
    );
    const forkPositionId = await forkLiquidity.positionTokenId();
    if ((await forkPositionManager.ownerOf(forkPositionId)).toLowerCase() !== (await forkLiquidity.getAddress()).toLowerCase()) {
      throw new Error("Real Uniswap v4 PositionManager did not mint the fork test NFT to SeasonLiquidityManager.");
    }
    if ((await forkPositionManager.getPositionLiquidity(forkPositionId)) !== ethers.parseEther("1")) {
      throw new Error("Real Uniswap v4 position liquidity did not match the requested fork test amount.");
    }

    const topUpMockFunding = ethers.parseEther("20");
    await (await forkWld.mint(await forkLiquidity.getAddress(), topUpMockFunding)).wait();
    await (await forkCly.mint(await forkLiquidity.getAddress(), topUpMockFunding)).wait();
    await (await forkLiquidity.increaseLiquidity(
      ethers.parseEther("0.1"), topUpMockFunding, topUpMockFunding, forkDeadline
    )).wait();
    await (await forkLiquidity.decreaseLiquidity(
      ethers.parseEther("0.05"), 0, 0, deployer.address, forkDeadline
    )).wait();
    await (await forkLiquidity.collectFees(deployer.address, forkDeadline)).wait();

    const finalForkLiquidity = await forkPositionManager.getPositionLiquidity(forkPositionId);
    if (finalForkLiquidity !== ethers.parseEther("1.05")) {
      throw new Error("Real Uniswap v4 top-up/withdrawal integration returned an unexpected liquidity balance.");
    }
    addresses.uniswapV4ForkIntegration = {
      status: "success",
      poolManager: WORLDCHAIN_V4_MAINNET.poolManager,
      positionManager: WORLDCHAIN_V4_MAINNET.positionManager,
      permit2: WORLDCHAIN_V4_MAINNET.permit2,
      positionTokenId: forkPositionId.toString(),
      liquidityAfterTopUpAndPartialWithdrawal: finalForkLiquidity.toString(),
      tokenPair: "temporary MockWLD/MockWLD",
      note: "Actual v4 contracts exercised on a local World Chain Mainnet fork only; temporary mock tokens, approved 0.00005 WLD/CLY reference price, 0.3% fee and full usable tick range. Mock funding is test-only and is not a production liquidity amount."
    };
    console.log("Uniswap v4 fork integration: seed, top-up, partial withdrawal and fee collection succeeded using temporary mock tokens.");
  }

  if (liveWorldChainProvider) await liveWorldChainProvider.destroy();

  if (process.env.DEPLOYMENT_REPORT_PATH) {
    const reportPath = path.resolve(process.env.DEPLOYMENT_REPORT_PATH);
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(addresses, null, 2) + "\n", { mode: 0o600 });
    console.log("Deployment execution report written to", reportPath);
  }

  console.log(JSON.stringify(addresses, null, 2));
  console.log(publicWorldChainMainnet
    ? "Mainnet contracts deployed and wired. Parcel sales remain closed until the administrator opens the configured presale; avatar sales open automatically in phase 2."
    : "Deployment is incomplete by design: both sales remain paused/not started; no public Mainnet deployment.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
