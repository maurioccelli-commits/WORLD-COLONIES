const { ethers } = require("hardhat");
const fs = require("node:fs");
const path = require("node:path");
const { validateAdminOwner, validateSafeController } = require("./admin-owner-validation");
const { buildConstructorArgs: buildGasReserveConstructorArgs } = require("./prepare-gas-reserve-deployment");

const WORLDCHAIN_V4_MAINNET = {
  poolManager: "0xb1860d529182ac3bc1f51fa2abd56662b7d13f33",
  positionManager: "0xc585e0f504613b5fbf874f21af14c65260fb41fa",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3"
};

const APPROVED_PRIZE_SCHEDULE_BPS = [1500, 1000, 700, 500, 400, 350, 300, 250, 200, 150, ...Array(20).fill(100), ...Array(20).fill(50), ...Array(50).fill(33)];
const WORLDCHAIN_GAS_RESERVE = {
  operator: "0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f",
  keeper: "0x05db2339B2c885CDfB3D8D3b3119653F1E9C4102",
  weth: "0x4200000000000000000000000000000000000006",
  swapRouter: "0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6",
  quoter: "0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c",
  poolFee: 3000
};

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

function parseRevenueSplit(chainId) {
  const names = ["REVENUE_PRIZE_BPS", "REVENUE_DEVELOPMENT_BPS", "REVENUE_CREATOR_BPS", "REVENUE_LIQUIDITY_BPS"];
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
    throw new Error("All DApp revenue must exactly match the approved 72.5/12.5/10/5 distribution.");
  }
  return values;
}

async function deployContract(name, args = []) {
  const Factory = await ethers.getContractFactory(name);
  const contract = await Factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}

async function deploySeasonLiquidityHook({ poolManagerAddress, wldAddress, seasonTokenAddress, ownerAddress, minimumReserve }) {
  const create2Deployer = await deployContract("SeasonLiquidityHookDeployer");
  const factory = await ethers.getContractFactory("SeasonLiquidityHook");
  const encodedConstructor = ethers.AbiCoder.defaultAbiCoder().encode(
    ["address", "address", "address", "address", "uint256"],
    [poolManagerAddress, wldAddress, seasonTokenAddress, ownerAddress, minimumReserve]
  );
  const initCode = ethers.concat([factory.bytecode, encodedConstructor]);
  const initCodeHash = ethers.keccak256(initCode);
  // beforeInitialize | afterInitialize | afterAddLiquidity | afterRemoveLiquidity | afterSwap | afterDonate
  const requiredFlags = 0x3550n;
  const flagMask = 0x3fffn;
  const deployerAddress = await create2Deployer.getAddress();
  let salt;
  let hookAddress;
  for (let nonce = 0n; nonce < 1_000_000n; nonce++) {
    const candidateSalt = ethers.zeroPadValue(ethers.toBeHex(nonce), 32);
    const candidate = ethers.getCreate2Address(deployerAddress, candidateSalt, initCodeHash);
    if ((BigInt(candidate) & flagMask) === requiredFlags) {
      salt = candidateSalt;
      hookAddress = candidate;
      break;
    }
  }
  if (!salt || !hookAddress) throw new Error("Could not mine a CREATE2 address for the exact SeasonLiquidityHook permissions.");
  await (await create2Deployer.deploy(salt, initCode)).wait();
  if ((await ethers.provider.getCode(hookAddress)) === "0x") {
    throw new Error("CREATE2 SeasonLiquidityHook deployment did not create bytecode at the mined address.");
  }
  const hook = await ethers.getContractAt("SeasonLiquidityHook", hookAddress);
  return { hook, create2Deployer, salt };
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  const expectedDeployerAddress = process.env.DEPLOYER_EXPECTED_ADDRESS;
  if (chainId === 480 && !expectedDeployerAddress) {
    throw new Error("DEPLOYER_EXPECTED_ADDRESS is required for World Chain Mainnet deployment.");
  }
  if (expectedDeployerAddress) {
    if (!ethers.isAddress(expectedDeployerAddress) ||
        expectedDeployerAddress.toLowerCase() !== deployer.address.toLowerCase()) {
      throw new Error("The connected deployer does not match DEPLOYER_EXPECTED_ADDRESS.");
    }
  }
  const landPriceWld = mainnetEconomicValue("LAND_PRICE_WLD", "1", chainId);
  const avatarPriceWld = mainnetEconomicValue("COMBAT_AVATAR_PRICE_WLD", "2.5", chainId);
  const attackBoostPriceWld = mainnetEconomicValue("ATTACK_BOOST_PRICE_WLD", "0.05", chainId);
  const shieldPriceWld = mainnetEconomicValue("SHIELD_PRICE_WLD", "0.05", chainId);
  const revenueSplit = parseRevenueSplit(chainId);

  const localWorldChainMainnetFork = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true" && network.name === "hardhat" && chainId === 480;
  const localWorldChainFork = localWorldChainMainnetFork;
  if (chainId === 480 && !localWorldChainMainnetFork) {
    throw new Error(
      "MAINNET BLOCKED: public deployment remains disabled pending explicit authorization, verified Mainnet configuration, current CI and gas validation. " +
      "Do not deploy or accept real WLD."
    );
  }
  if (!localWorldChainFork && chainId !== 480) {
    throw new Error(`Unsupported chain ID ${chainId}. WORLD COLONIES production requires World Chain Mainnet (480).`);
  }

  // The contract owner is the controlling EOA. The Safe is verified independently.
  if (process.env.REQUIRE_ADMIN_OWNER_ADDRESS === "true" && !process.env.ADMIN_OWNER_ADDRESS) {
    throw new Error("ADMIN_OWNER_ADDRESS is required for this deployment.");
  }
  if (chainId === 480 && !process.env.ADMIN_OWNER_TYPE) {
    throw new Error("ADMIN_OWNER_TYPE must be explicitly configured for World Chain Mainnet.");
  }
  if (chainId === 480 && (!process.env.ADMIN_OWNER_ADDRESS || !process.env.ADMIN_SAFE_ADDRESS ||
      !process.env.ADMIN_SAFE_SIGNER_ADDRESS || !process.env.ADMIN_OWNER_TYPE)) {
    throw new Error("World Chain Mainnet requires ADMIN_OWNER_ADDRESS (controlling EOA), ADMIN_SAFE_ADDRESS, ADMIN_SAFE_SIGNER_ADDRESS and explicit ADMIN_OWNER_TYPE.");
  }
  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || deployer.address;
  const adminOwnerType = process.env.ADMIN_OWNER_TYPE || "auto";
  const expectedSafeAddress = "0x9980305c44450fC469b307640F6861eCE6Ec2cA2";
  const expectedSafeSigner = "0xB893c1812872C9fAae545c58212b26b5929B96f8";
  let adminSafeAddress = process.env.ADMIN_SAFE_ADDRESS || "";
  if (chainId === 480) {
    if (adminOwnerAddress.toLowerCase() !== expectedSafeSigner.toLowerCase() || adminOwnerType !== "eoa") {
      throw new Error("ADMIN_OWNER_ADDRESS debe ser la EOA firmante aprobada y ADMIN_OWNER_TYPE=eoa; no debe ser la dirección Safe.");
    }
    if (adminSafeAddress.toLowerCase() !== expectedSafeAddress.toLowerCase() ||
        process.env.ADMIN_SAFE_SIGNER_ADDRESS.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
      throw new Error("ADMIN_SAFE_ADDRESS y ADMIN_SAFE_SIGNER_ADDRESS deben coincidir con la Safe aprobada y su EOA controladora.");
    }
  }
  const adminOwnerValidation = await validateAdminOwner({
    address: adminOwnerAddress, provider: ethers.provider, ethers, ownerType: adminOwnerType
  });
  if (chainId === 480) {
    const safeValidation = await validateSafeController({
      safeAddress: adminSafeAddress,
      expectedSigner: adminOwnerAddress,
      provider: ethers.provider,
      ethers
    });
    console.log("Administrator Safe validation:", safeValidation);
  }
  console.log("Administrator owner validation:", adminOwnerValidation.type,
    adminOwnerValidation.codeHash || "EOA (no contract bytecode)");

  const schedule = parsePrizeSchedule();
  const maxWinners = Number(process.env.MAX_WINNERS || 100);
  if (!Number.isInteger(maxWinners) || maxWinners !== 100 || schedule.length !== 100) {
    throw new Error("MAX_WINNERS must be 100 and the prize schedule must contain exactly 100 positions.");
  }

  const requireTreasuryAddresses = chainId === 480 || process.env.REQUIRE_TREASURY_ADDRESSES === "true";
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
  const presaleStartDelaySeconds = BigInt(process.env.SEASON_START_DELAY_SECONDS || "86400");
  if (chainId === 480 && (process.env.SEASON_DURATION_DAYS === undefined || process.env.SEASON_DURATION_DAYS.trim() === "")) {
    throw new Error("SEASON_DURATION_DAYS must be explicitly configured before creating a World Chain Mainnet season.");
  }
  const seasonDurationDays = BigInt(process.env.SEASON_DURATION_DAYS || "15");
  if (seasonDurationDays <= 0n || seasonDurationDays > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("SEASON_DURATION_DAYS must be a positive safe integer.");
  const seasonTokenName = process.env.SEASON_TOKEN_NAME?.trim();
  const seasonTokenSymbol = process.env.SEASON_TOKEN_SYMBOL?.trim();
  if (!seasonTokenName || !seasonTokenSymbol) {
    throw new Error("SEASON_TOKEN_NAME and SEASON_TOKEN_SYMBOL must be explicitly configured for every season.");
  }
  if (chainId === 480 && (process.env.LAND_PRESALE_DURATION_SECONDS === undefined || process.env.LAND_PRESALE_DURATION_SECONDS.trim() === "")) {
    throw new Error("LAND_PRESALE_DURATION_SECONDS must be explicitly configured before creating a World Chain Mainnet season.");
  }
  const landPresaleDurationSeconds = BigInt(process.env.LAND_PRESALE_DURATION_SECONDS || "0");
  if (landPresaleDurationSeconds < 0n || landPresaleDurationSeconds > 0xffffffffffffffffn) {
    throw new Error("LAND_PRESALE_DURATION_SECONDS must be a non-negative uint64 value.");
  }
  if (presaleStartDelaySeconds < 3600n) throw new Error("SEASON_START_DELAY_SECONDS must be at least 3600.");

  const simulationStartBlock = await ethers.provider.getBlockNumber();
  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  if (chainId === 480 && !wldAddress) {
    throw new Error("WLD_TOKEN_ADDRESS must identify the real World Chain Mainnet WLD contract; MockWLD deployment is forbidden.");
  }
  let wld;
  let mockWldAddress = null;
  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    if (wldAddress.toLowerCase() === ethers.ZeroAddress.toLowerCase()) throw new Error("WLD_TOKEN_ADDRESS must not be the zero address.");
    const wldCode = await ethers.provider.getCode(wldAddress);
    if (wldCode === "0x") throw new Error("WLD_TOKEN_ADDRESS has no contract bytecode on the target chain.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }

  const latest = await ethers.provider.getBlock("latest");
  const seasonStart = BigInt(latest.timestamp) + presaleStartDelaySeconds + landPresaleDurationSeconds;

  console.log("Deploying WORLD COLONIES seasonal core to", localWorldChainMainnetFork
    ? "LOCAL World Chain Mainnet fork (no public transactions)"
    : "World Chain Mainnet", {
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
  const seasonTx = await manager["createSeason(string,string,uint64,uint64)"](seasonTokenName, seasonTokenSymbol, seasonStart, seasonDurationDays);
  const seasonTokenCreationReceipt = await seasonTx.wait();
  if (!seasonTokenCreationReceipt || seasonTokenCreationReceipt.status !== 1 ||
      !Number.isSafeInteger(seasonTokenCreationReceipt.blockNumber) || seasonTokenCreationReceipt.blockNumber < 0) {
    throw new Error("Could not verify the season-token creation receipt and block; refusing to write an indexer deployment manifest.");
  }
  // createSeason deploys the season-specific ERC-20 internally. The indexer
  // scans ScoreAccrued events emitted by this token, so its creation transaction
  // is the correct automatic starting block (not the later land-NFT deployment).
  const seasonTokenCreationTxHash = seasonTx.hash.toLowerCase();
  const deploymentBlock = seasonTokenCreationReceipt.blockNumber;
  const seasonId = await manager.seasonCount();
  await (await manager.setSeasonPrices(seasonId, ethers.parseEther(landPriceWld), ethers.parseEther(avatarPriceWld), ethers.parseEther(shieldPriceWld), ethers.parseEther(attackBoostPriceWld))).wait();
  const presaleDurationTx = await manager.setSeasonLandPresaleDuration(seasonId, landPresaleDurationSeconds);
  const presaleDurationReceipt = await presaleDurationTx.wait();
  if (!presaleDurationReceipt || presaleDurationReceipt.status !== 1) {
    throw new Error("Could not verify the Season 1 land presale duration configuration receipt.");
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
  if (!landDeploymentReceipt || landDeploymentReceipt.status !== 1) {
    throw new Error("Could not verify the land NFT deployment receipt.");
  }
  const landDeploymentBlock = landDeploymentReceipt.blockNumber;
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
    ...revenueSplit
  ]);

  // GasReserve is part of every World Chain Mainnet deployment. The Safe owns
  // both contracts from construction; the deployer never receives lasting control.
  let gasReserveAdapter = null;
  let gasReserve = null;
  let gasReserveWldAllowance = null;
  if (chainId === 480) {
    const operatorAddress = ethers.getAddress(process.env.OPERATOR_ADDRESS || "");
    const keeperAddress = ethers.getAddress(process.env.KEEPER_ADDRESS || "");
    if (operatorAddress.toLowerCase() !== WORLDCHAIN_GAS_RESERVE.operator.toLowerCase()) {
      throw new Error("OPERATOR_ADDRESS must match the funded, approved World Colonies operator EOA.");
    }
    if (keeperAddress.toLowerCase() !== WORLDCHAIN_GAS_RESERVE.keeper.toLowerCase()) {
      throw new Error("KEEPER_ADDRESS must match the approved dedicated GasReserve Keeper EOA.");
    }
    if (!process.env.GAS_RESERVE_WLD_ALLOWANCE ||
        !/^\d+(?:\.\d{1,18})?$/.test(process.env.GAS_RESERVE_WLD_ALLOWANCE)) {
      throw new Error("GAS_RESERVE_WLD_ALLOWANCE must be an explicit finite positive WLD amount.");
    }
    gasReserveWldAllowance = ethers.parseUnits(process.env.GAS_RESERVE_WLD_ALLOWANCE, 18);
    if (gasReserveWldAllowance <= 0n) throw new Error("GAS_RESERVE_WLD_ALLOWANCE must be greater than zero.");

    gasReserveAdapter = await deployContract("WorldChainWldToNativeEthAdapter", [
      adminOwnerAddress, wld, WORLDCHAIN_GAS_RESERVE.weth,
      WORLDCHAIN_GAS_RESERVE.swapRouter, WORLDCHAIN_GAS_RESERVE.poolFee
    ]);
    const preparedGasReserve = buildGasReserveConstructorArgs({
      ETH_USD_PRICE_USD: process.env.ETH_USD_PRICE_USD,
      GAS_RESERVE_TARGET_USD: process.env.GAS_RESERVE_TARGET_USD,
      GAS_RESERVE_TARGET_ETH: process.env.GAS_RESERVE_TARGET_ETH,
      GAS_RESERVE_MAX_WLD_PER_REFILL: process.env.GAS_RESERVE_MAX_WLD_PER_REFILL,
      GAS_RESERVE_MAX_WLD_PER_DAY: process.env.GAS_RESERVE_MAX_WLD_PER_DAY,
      GAS_RESERVE_COOLDOWN_SECONDS: process.env.GAS_RESERVE_COOLDOWN_SECONDS,
      ADMIN_SAFE_ADDRESS: adminSafeAddress,
      WLD_TOKEN_ADDRESS: wld,
      DEVELOPMENT_TREASURY_ADDRESS: developmentTreasury,
      OPERATOR_ADDRESS: operatorAddress,
      KEEPER_ADDRESS: keeperAddress,
      GAS_RESERVE_ADAPTER_ADDRESS: await gasReserveAdapter.getAddress()
    });
    gasReserve = await deployContract("GasReserve", preparedGasReserve.args);
    const [reserveOwner, adapterOwner, reserveOperator, reserveKeeper, reserveAdapter] = await Promise.all([
      gasReserve.owner(), gasReserveAdapter.owner(), gasReserve.operator(), gasReserve.keeper(), gasReserve.adapter()
    ]);
    if (reserveOwner.toLowerCase() !== adminSafeAddress.toLowerCase() ||
        adapterOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() ||
        reserveOperator.toLowerCase() !== operatorAddress.toLowerCase() ||
        reserveKeeper.toLowerCase() !== keeperAddress.toLowerCase() ||
        reserveAdapter.toLowerCase() !== (await gasReserveAdapter.getAddress()).toLowerCase()) {
      throw new Error("GasReserve ownership, operator, Keeper or adapter wiring does not match the approved Mainnet configuration.");
    }
  }

  let liquidityTreasuryAddress = process.env.LIQUIDITY_TREASURY_ADDRESS || "";
  let liquidityManager = null;
  const deploySeasonLiquidityManager =
    localWorldChainMainnetFork || process.env.DEPLOY_SEASON_LIQUIDITY_MANAGER === "true";
  if (chainId === 480 && !liquidityTreasuryAddress && !deploySeasonLiquidityManager) {
    throw new Error("World Chain Mainnet requires a liquidity treasury contract for the approved 5% revenue allocation.");
  }
  if (deploySeasonLiquidityManager && liquidityTreasuryAddress) {
    throw new Error("Do not combine DEPLOY_SEASON_LIQUIDITY_MANAGER with LIQUIDITY_TREASURY_ADDRESS.");
  }
  let liquidityHook = null;
  let liquidityHookDeployer = null;
  let liquidityHookSalt = null;
  let initialPoolTickLower = null;
  let initialPoolTickUpper = null;
  if (deploySeasonLiquidityManager) {
    if (chainId !== 480) {
      throw new Error("SeasonLiquidityManager is supported only on World Chain Mainnet or its local fork.");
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
    const minimumReserveText = process.env.SEASON_TOKEN_MIN_POOL_RESERVE;
    if (!minimumReserveText || !/^\d+(?:\.\d{1,18})?$/.test(minimumReserveText)) {
      throw new Error("SEASON_TOKEN_MIN_POOL_RESERVE must be explicitly configured as a positive seasonal-token amount; no economic reserve default is assumed.");
    }
    const minimumReserve = ethers.parseUnits(minimumReserveText, 18);
    if (minimumReserve === 0n) throw new Error("SEASON_TOKEN_MIN_POOL_RESERVE must be greater than zero.");
    if (minimumReserve >= ethers.parseEther("20000")) {
      throw new Error("SEASON_TOKEN_MIN_POOL_RESERVE must be below the 20,000-token initial seed; the seed itself must be able to satisfy the configured minimum.");
    }
    const lowerTickText = process.env.INITIAL_POOL_TICK_LOWER;
    const upperTickText = process.env.INITIAL_POOL_TICK_UPPER;
    if (!/^-?\d+$/.test(lowerTickText || "") || !/^-?\d+$/.test(upperTickText || "")) {
      throw new Error("INITIAL_POOL_TICK_LOWER and INITIAL_POOL_TICK_UPPER must be explicitly configured as integer ticks; no initial-position range is assumed.");
    }
    initialPoolTickLower = Number(lowerTickText);
    initialPoolTickUpper = Number(upperTickText);
    if (
      !Number.isSafeInteger(initialPoolTickLower) || !Number.isSafeInteger(initialPoolTickUpper) ||
      initialPoolTickLower < -887272 || initialPoolTickUpper > 887272 ||
      initialPoolTickLower >= initialPoolTickUpper ||
      initialPoolTickLower % 60 !== 0 || initialPoolTickUpper % 60 !== 0
    ) {
      throw new Error("Initial LP ticks must be ordered, within Uniswap v4 tick bounds and multiples of 60.");
    }

    const seasonTokenAddress = (await manager.seasons(seasonId)).token;
    const hookDeployment = await deploySeasonLiquidityHook({
      poolManagerAddress,
      wldAddress: wld,
      seasonTokenAddress,
      ownerAddress: deployer.address,
      minimumReserve
    });
    liquidityHook = hookDeployment.hook;
    liquidityHookDeployer = hookDeployment.create2Deployer;
    liquidityHookSalt = hookDeployment.salt;

    liquidityManager = await deployContract("SeasonLiquidityManager", [
      deployer.address,
      wld,
      await manager.getAddress(),
      seasonId,
      poolManagerAddress,
      positionManagerAddress,
      permit2Address,
      await liquidityHook.getAddress(),
      initialPoolTickLower,
      initialPoolTickUpper
    ]);
    liquidityTreasuryAddress = await liquidityManager.getAddress();
    await (await liquidityManager.setCreatorTreasury(creatorTreasury)).wait();
    if ((await liquidityManager.creatorTreasury()).toLowerCase() !== creatorTreasury.toLowerCase()) {
      throw new Error("SeasonLiquidityManager creator treasury was not configured and verified.");
    }
    const feeAutomationKeeper = process.env.KEEPER_ADDRESS || (chainId === 480 ? "" : deployer.address);
    if (!ethers.isAddress(feeAutomationKeeper) || feeAutomationKeeper === ethers.ZeroAddress) {
      throw new Error("KEEPER_ADDRESS must identify the dedicated LP fee automation EOA.");
    }
    await (await liquidityManager.setFeeAutomationKeeper(feeAutomationKeeper)).wait();
    if ((await liquidityManager.feeAutomationKeeper()).toLowerCase() !== feeAutomationKeeper.toLowerCase()) {
      throw new Error("SeasonLiquidityManager fee automation keeper was not configured and verified.");
    }
    const seedAutomationKeeper = process.env.OPERATOR_ADDRESS || deployer.address;
    if (!ethers.isAddress(seedAutomationKeeper) || seedAutomationKeeper === ethers.ZeroAddress) {
      throw new Error("OPERATOR_ADDRESS must identify the restricted lifecycle pool-seed EOA.");
    }
    await (await liquidityManager.setSeedAutomationKeeper(seedAutomationKeeper)).wait();
    if ((await liquidityManager.seedAutomationKeeper()).toLowerCase() !== seedAutomationKeeper.toLowerCase()) {
      throw new Error("SeasonLiquidityManager seed automation keeper was not configured and verified.");
    }
    await (await liquidityHook.setPoolCreator(liquidityTreasuryAddress)).wait();

    // The full 20m reserve stays in Development Treasury; only the fixed manager may draw
    // the exact season-token amount required by the seed or each WLD-backed LP batch.
    const seasonalLiquidityReserve = ethers.parseEther("20000000");
    if (developmentTreasury.toLowerCase() === liquidityTreasuryAddress.toLowerCase()) {
      throw new Error("Development Treasury must remain separate from SeasonLiquidityManager.");
    }
    await (await manager.configureLiquidityTreasury(
      seasonId,
      developmentTreasury,
      seasonalLiquidityReserve
    )).wait();
    await (await manager.mintLiquidityTreasury(seasonId, seasonalLiquidityReserve)).wait();
    await (await manager.setSeasonLiquidityManager(seasonId, liquidityTreasuryAddress)).wait();

    const configuredSeasonToken = (await manager.seasons(seasonId)).token;
    const seasonTokenContract = new ethers.Contract(
      configuredSeasonToken,
      [
        "function liquidityTreasury() view returns (address)",
        "function liquidityManager() view returns (address)",
        "function liquidityMintCap() view returns (uint256)",
        "function liquidityMinted() view returns (uint256)",
        "function liquidityReleased() view returns (uint256)",
        "function balanceOf(address) view returns (uint256)"
      ],
      ethers.provider
    );
    if (
      (await seasonTokenContract.liquidityTreasury()).toLowerCase() !== developmentTreasury.toLowerCase() ||
      (await seasonTokenContract.liquidityManager()).toLowerCase() !== liquidityTreasuryAddress.toLowerCase() ||
      (await seasonTokenContract.liquidityMintCap()) !== seasonalLiquidityReserve ||
      (await seasonTokenContract.liquidityMinted()) !== seasonalLiquidityReserve ||
      (await seasonTokenContract.liquidityReleased()) !== 0n ||
      (await seasonTokenContract.balanceOf(developmentTreasury)) !== seasonalLiquidityReserve
    ) {
      throw new Error("Season token's 20,000,000-token reserve was not retained in Development Treasury and bound to its liquidity manager.");
    }

    // Initial pool seeding is performed by the season lifecycle Keeper only after owner setup,
    // the complete 20m token allocation and explicit 1 WLD funding are verified.
    if (process.env.SEED_INITIAL_POOL === "true") {
      throw new Error("Do not seed during deployment. Authorize the lifecycle Keeper and let it seed before opening parcel sales.");
    }

    if (await liquidityManager.poolSeeded()) {
      const positionManagerView = new ethers.Contract(
        positionManagerAddress,
        ["function ownerOf(uint256) view returns (address)"],
        ethers.provider
      );
      const seededPositionId = await liquidityManager.positionTokenId();
      if (
        (await positionManagerView.ownerOf(seededPositionId)).toLowerCase() !== liquidityTreasuryAddress.toLowerCase() ||
        (await liquidityHook.trackedSeasonTokenInventory()) < minimumReserve
      ) {
        throw new Error("The dual-asset v4 seed or configured seasonal-token reserve could not be verified.");
      }
    }
  }
  if (liquidityTreasuryAddress) {
    if (!ethers.isAddress(liquidityTreasuryAddress) || (await ethers.provider.getCode(liquidityTreasuryAddress)) === "0x") {
      throw new Error("LIQUIDITY_TREASURY_ADDRESS debe ser un contrato válido.");
    }
    await (await sale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    await (await avatarSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    await (await consumables.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    // All commercial products feed one season-wide sales-unit counter.
    await (await liquidityManager.setSaleModule(await sale.getAddress(), true)).wait();
    await (await liquidityManager.setSaleModule(await avatarSale.getAddress(), true)).wait();
    await (await liquidityManager.setSaleModule(await consumables.getAddress(), true)).wait();
  }

  const production = await deployContract("ProductionEngine", [
    await land.getAddress(),
    await manager.getAddress(),
    seasonId,
    productionRate
  ]);
  await (await manager.setSeasonModule(seasonId, await production.getAddress(), true, false)).wait();
  await (await manager.setSeasonClosureModules(seasonId, await production.getAddress(), await vault.getAddress())).wait();
  const merkleFinalizerAddress = process.env.MERKLE_FINALIZER_ADDRESS || "";
  const merkleAuditorAddress = process.env.MERKLE_AUDITOR_ADDRESS || "";
  if (Boolean(merkleFinalizerAddress) !== Boolean(merkleAuditorAddress)) {
    throw new Error("MERKLE_FINALIZER_ADDRESS and MERKLE_AUDITOR_ADDRESS must be configured together.");
  }
  if (merkleFinalizerAddress) {
    if (!ethers.isAddress(merkleFinalizerAddress) || !ethers.isAddress(merkleAuditorAddress) ||
        merkleFinalizerAddress.toLowerCase() === merkleAuditorAddress.toLowerCase() ||
        merkleFinalizerAddress === ethers.ZeroAddress || merkleAuditorAddress === ethers.ZeroAddress) {
      throw new Error("Merkle finalizer and auditor must be two distinct valid EOAs.");
    }
    const [finalizerCode, auditorCode] = await Promise.all([
      ethers.provider.getCode(merkleFinalizerAddress), ethers.provider.getCode(merkleAuditorAddress)
    ]);
    if (finalizerCode !== "0x" || auditorCode !== "0x") {
      throw new Error("Merkle finalizer and auditor addresses must be EOAs without contract code.");
    }
    await (await vault.setAuthorizedFinalizer(seasonId, merkleFinalizerAddress, true)).wait();
    await (await vault.setAuthorizedAuditor(seasonId, merkleAuditorAddress, true)).wait();
  }
  if (liquidityManager) {
    await (await liquidityManager.setSeasonFinalizer(await production.getAddress())).wait();
    await (await production.setLiquidityManager(await liquidityManager.getAddress())).wait();
    if ((await liquidityManager.authorizedSeasonFinalizer()).toLowerCase() !== (await production.getAddress()).toLowerCase() ||
        !(await production.liquidityManagerConfigured())) {
      throw new Error("The exact production snapshot is not wired to finalize the global liquidity sales counter.");
    }
  }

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

  if (liquidityHook) {
    await (await liquidityHook.transferOwnership(adminOwnerAddress)).wait();
    if ((await liquidityHook.owner()).toLowerCase() !== adminOwnerAddress.toLowerCase()) {
      throw new Error("SeasonLiquidityHook ownership did not finish under ADMIN_OWNER_ADDRESS.");
    }
  }

  const [finalRegistryOwner, finalControllerOwner, finalProgressionOwner] = await Promise.all([
    registry.owner(), adminAssets.owner(), progression.owner()
  ]);
  if ([finalRegistryOwner, finalControllerOwner, finalProgressionOwner].some(owner => owner.toLowerCase() !== adminOwnerAddress.toLowerCase())) {
    throw new Error("Registry, grant controller and progression must all finish under ADMIN_OWNER_ADDRESS.");
  }

  // Full second-season deployment E2E: run only inside the local World Chain fork,
  // after the first season has transferred its administrative ownership.
  let secondSeasonE2E = null;
  if (localWorldChainMainnetFork && process.env.RUN_SECOND_SEASON_E2E === "true") {
    if (adminOwnerType !== "eoa" || (await ethers.provider.getCode(adminOwnerAddress)) !== "0x") {
      throw new Error("Second-season fork E2E requires the configured admin controller to be an EOA.");
    }
    const originalEnv = {};
    const envOverrides = {
      ALLOW_WORLDCHAIN_MAINNET_DEPLOYMENT: "YES",
      WORLDCHAIN_MAINNET_DEPLOYMENT_CONFIRMATION: "WORLD-COLONIES-REAL-SEASON",
      ADMIN_OWNER_TYPE: "eoa",
      DEPLOY_SEASON_LIQUIDITY_MANAGER: "true",
      LIQUIDITY_TREASURY_ADDRESS: "",
      SEASON_MANAGER_ADDRESS: await manager.getAddress(),
      PRIZE_VAULT_ADDRESS: await vault.getAddress(),
      PLAYER_REGISTRY_ADDRESS: await registry.getAddress(),
      WLD_TOKEN_ADDRESS: wld,
      ADMIN_OWNER_ADDRESS: adminOwnerAddress,
      ADMIN_SAFE_ADDRESS: adminSafeAddress,
      ADMIN_SAFE_SIGNER_ADDRESS: adminOwnerAddress,
      SEASON_TOKEN_MIN_POOL_RESERVE: process.env.SEASON_TOKEN_MIN_POOL_RESERVE,
      KEEPER_ADDRESS: process.env.KEEPER_ADDRESS,
      CREATOR_TREASURY_ADDRESS: creatorTreasury,
      DEVELOPMENT_TREASURY_ADDRESS: developmentTreasury,
      LAND_PRICE_WLD: landPriceWld,
      COMBAT_AVATAR_PRICE_WLD: avatarPriceWld,
      SHIELD_PRICE_WLD: shieldPriceWld,
      ATTACK_BOOST_PRICE_WLD: attackBoostPriceWld,
      TOKENS_PER_LAND_PER_HOUR: process.env.TOKENS_PER_LAND_PER_HOUR || "1",
      REVENUE_PRIZE_BPS: "7250",
      REVENUE_DEVELOPMENT_BPS: "1250",
      REVENUE_CREATOR_BPS: "1000",
      REVENUE_LIQUIDITY_BPS: "500"
    };
    for (const [key, value] of Object.entries(envOverrides)) {
      originalEnv[key] = process.env[key];
      if (value === undefined || value === null || value === "") delete process.env[key];
      else process.env[key] = value;
    }
    const e2ePresaleDuration = landPresaleDurationSeconds;
    const e2eDurationDays = seasonDurationDays;
    const e2eTokenName = process.env.SECOND_SEASON_E2E_TOKEN_NAME || "WORLD COLONIES E2E SEASON 2";
    const e2eTokenSymbol = process.env.SECOND_SEASON_E2E_TOKEN_SYMBOL || "WCE2E2";
    let impersonating = false;
    try {
      await ethers.provider.send("hardhat_impersonateAccount", [adminOwnerAddress]);
      impersonating = true;
      await ethers.provider.send("hardhat_setBalance", [adminOwnerAddress, "0x56BC75E2D63100000"]);
      const adminSigner = await ethers.getSigner(adminOwnerAddress);
      const latestBeforeSecondSeason = await ethers.provider.getBlock("latest");
      const firstSeasonState = await manager.seasons(seasonId);
      const secondSeasonStart = BigInt(firstSeasonState.endTime) + 86400n + e2ePresaleDuration + 7200n;
      if (secondSeasonStart <= BigInt(latestBeforeSecondSeason.timestamp) + 3600n + e2ePresaleDuration) {
        throw new Error("Second-season E2E cannot satisfy the non-overlap and deployment lead-time requirements.");
      }
      const createSecondSeasonTx = await manager.connect(adminSigner)[
        "createSeason(string,string,uint64,uint64)"
      ](e2eTokenName, e2eTokenSymbol, secondSeasonStart, e2eDurationDays);
      const secondSeasonReceipt = await createSecondSeasonTx.wait();
      if (!secondSeasonReceipt || secondSeasonReceipt.status !== 1) {
        throw new Error("Second-season E2E could not verify the on-chain season creation receipt.");
      }
      const secondSeasonId = await manager.seasonCount();
      await (await manager.connect(adminSigner).setSeasonPrices(
        secondSeasonId,
        ethers.parseEther(landPriceWld),
        ethers.parseEther(avatarPriceWld),
        ethers.parseEther(shieldPriceWld),
        ethers.parseEther(attackBoostPriceWld)
      )).wait();
      await (await manager.connect(adminSigner).setSeasonLandPresaleDuration(
        secondSeasonId, e2ePresaleDuration
      )).wait();
      process.env.SEASON_ID = secondSeasonId.toString();
      const { main: deploySeasonModules } = require("./deploy-season-modules");
      const secondSeasonDeployment = await deploySeasonModules({ operator: adminSigner });
      const secondSeason = await manager.seasons(secondSeasonId);
      const secondSeasonLiquidityAddress = secondSeasonDeployment.liquidityManager;
      if (!secondSeasonLiquidityAddress || !secondSeasonDeployment.liquidityHook) {
        throw new Error("Second-season E2E did not deploy its season-specific liquidity manager and Hook.");
      }
      const secondSeasonLiquidity = await ethers.getContractAt("SeasonLiquidityManager", secondSeasonLiquidityAddress);
      const secondSeasonHook = await ethers.getContractAt("SeasonLiquidityHook", secondSeasonDeployment.liquidityHook);
      const secondToken = new ethers.Contract(secondSeason.token, [
        "function liquidityTreasury() view returns(address)",
        "function liquidityManager() view returns(address)",
        "function liquidityMintCap() view returns(uint256)",
        "function liquidityMinted() view returns(uint256)",
        "function liquidityReleased() view returns(uint256)",
        "function balanceOf(address) view returns(uint256)",
        "function combatControllers(address) view returns(bool)"
      ], ethers.provider);
      const secondProduction = await ethers.getContractAt("ProductionEngine", secondSeasonDeployment.contracts.productionEngine);
      const secondCombat = await ethers.getContractAt("CombatEngine", secondSeasonDeployment.contracts.combatEngine);
      const [liquidityOwner, liquiditySeasonId, liquidityToken, liquidityWld, liquidityCreator,
        liquidityKeeper, liquidityFinalizer, liquidityPoolSeeded, hookOwner, hookWld, hookToken,
        hookPoolCreator, tokenTreasury, tokenManager, tokenCap, tokenMinted, tokenReleased, tokenBalance, productionLiquidityManager] =
        await Promise.all([
          secondSeasonLiquidity.owner(), secondSeasonLiquidity.seasonId(), secondSeasonLiquidity.seasonToken(),
          secondSeasonLiquidity.wld(), secondSeasonLiquidity.creatorTreasury(),
          secondSeasonLiquidity.feeAutomationKeeper(), secondSeasonLiquidity.authorizedSeasonFinalizer(),
          secondSeasonLiquidity.poolSeeded(), secondSeasonHook.owner(), secondSeasonHook.wld(),
          secondSeasonHook.seasonToken(), secondSeasonHook.poolCreator(),
          secondToken.liquidityTreasury(), secondToken.liquidityManager(),
          secondToken.liquidityMintCap(), secondToken.liquidityMinted(), secondToken.liquidityReleased(),
          secondToken.balanceOf(developmentTreasury), secondProduction.liquidityManager()
        ]);
      const secondSeasonWldBalance = await new ethers.Contract(
        wld, ["function balanceOf(address) view returns(uint256)"], ethers.provider
      ).balanceOf(secondSeasonLiquidityAddress);
      const secondFeeSettler = await secondSeasonLiquidity.feeSettler();
      const secondSeasonModules = [
        secondSeasonDeployment.collections.landNFT,
        secondSeasonDeployment.collections.avatarNFT,
        secondSeasonDeployment.contracts.rankingEngine,
        secondSeasonDeployment.contracts.productionEngine,
        secondSeasonDeployment.contracts.landProgression,
        secondSeasonDeployment.contracts.seasonEventEngine,
        secondSeasonDeployment.contracts.combatEngine,
        secondSeasonDeployment.contracts.combatConsumables,
        secondSeasonDeployment.sales.landSale,
        secondSeasonDeployment.sales.avatarSale,
        secondFeeSettler
      ];
      for (const address of secondSeasonModules) {
        if (!address || (await ethers.provider.getCode(address)) === "0x") {
          throw new Error("Second-season E2E found a missing deployed module: " + address);
        }
      }
      if (
        liquidityOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() ||
        BigInt(liquiditySeasonId) !== BigInt(secondSeasonId) ||
        liquidityToken.toLowerCase() !== secondSeason.token.toLowerCase() ||
        liquidityWld.toLowerCase() !== wld.toLowerCase() ||
        liquidityCreator.toLowerCase() !== creatorTreasury.toLowerCase() ||
        liquidityKeeper.toLowerCase() !== process.env.KEEPER_ADDRESS.toLowerCase() ||
        liquidityFinalizer.toLowerCase() !== secondSeasonDeployment.contracts.productionEngine.toLowerCase() ||
        productionLiquidityManager.toLowerCase() !== secondSeasonLiquidityAddress.toLowerCase() ||
        hookOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() ||
        hookWld.toLowerCase() !== wld.toLowerCase() ||
        hookToken.toLowerCase() !== secondSeason.token.toLowerCase() ||
        hookPoolCreator.toLowerCase() !== secondSeasonLiquidityAddress.toLowerCase() ||
        tokenTreasury.toLowerCase() !== developmentTreasury.toLowerCase() ||
        tokenManager.toLowerCase() !== secondSeasonLiquidityAddress.toLowerCase() ||
        tokenCap !== ethers.parseEther("20000000") ||
        tokenMinted !== ethers.parseEther("20000000") ||
        tokenReleased !== 0n ||
        tokenBalance !== ethers.parseEther("20000000") ||
        (await secondToken.combatControllers(secondSeasonDeployment.contracts.combatEngine)) !== true ||
        secondSeasonWldBalance !== 0n || liquidityPoolSeeded
      ) {
        throw new Error("Second-season E2E on-chain wiring, token reserve, Keeper, finalizer or no-seed invariant failed.");
      }
      secondSeasonE2E = {
        status: "success",
        seasonId: secondSeasonId.toString(),
        seasonToken: secondSeason.token,
        liquidityManager: secondSeasonLiquidityAddress,
        liquidityHook: secondSeasonDeployment.liquidityHook,
        feeSettler: secondFeeSettler,
        productionFinalizer: liquidityFinalizer,
        reservedSeasonTokens: ethers.parseEther("20000000").toString(),
        reserveCustodian: developmentTreasury,
        reserveDrawnAtDeployment: "0",
        initialPoolSeeded: false,
        wldTransferredToLiquidityManager: "0"
      };
      console.log("Second-season deployment E2E succeeded on the local World Chain Mainnet fork.");
    } finally {
      if (impersonating) await ethers.provider.send("hardhat_stopImpersonatingAccount", [adminOwnerAddress]);
      for (const [key, value] of Object.entries(originalEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  const addresses = {
    deploymentMode: localWorldChainMainnetFork ? "local-fork-simulation" : "world-chain-mainnet",
    network: network.name,
    chainId,
    deployer: deployer.address,
    adminOwner: adminOwnerAddress,
    adminMode: (await ethers.provider.getCode(adminOwnerAddress)) === "0x" ? "single-owner" : "smart-account-owner",
    wld,
    mockWldAddress,
    seasonId: seasonId.toString(),
    seasonTokenName,
    seasonTokenSymbol,
    seasonStart: seasonStart.toString(),
    seasonDurationSeconds: Number(seasonDurationDays * 86400n),
    landPresaleDurationSeconds: landPresaleDurationSeconds.toString(),
    deploymentBlock,
    indexerFromBlock: deploymentBlock,
    seasonTokenCreationBlock: deploymentBlock,
    seasonTokenCreationTxHash,
    landDeploymentBlock,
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
    creatorTreasury,
    secondSeasonE2E,
    seasonLiquidityManager: liquidityManager ? await liquidityManager.getAddress() : ethers.ZeroAddress,
    seasonLiquidityFeeSettler: liquidityManager ? await liquidityManager.feeSettler() : ethers.ZeroAddress,
    seasonLiquidityFeeKeeper: liquidityManager ? await liquidityManager.feeAutomationKeeper() : ethers.ZeroAddress,
    seasonLiquidityHook: liquidityHook ? await liquidityHook.getAddress() : ethers.ZeroAddress,
    seasonLiquidityHookDeployer: liquidityHookDeployer ? await liquidityHookDeployer.getAddress() : ethers.ZeroAddress,
    seasonLiquidityHookCreate2Salt: liquidityHookSalt || null,
    initialPoolTickLower,
    initialPoolTickUpper,
    initialPoolSeedStatus: liquidityManager ? (await liquidityManager.poolSeeded() ? "SEEDED_DUAL_ASSET_1_WLD_PLUS_20000_SEASON_TOKEN" : "PENDING_LIFECYCLE_KEEPER_AFTER_OWNER_SETUP_AND_1_WLD_FUNDING") : "NOT_DEPLOYED",
    liquidityTreasury: liquidityTreasuryAddress || ethers.ZeroAddress,
    gasReserve: gasReserve ? await gasReserve.getAddress() : ethers.ZeroAddress,
    gasReserveAdapter: gasReserveAdapter ? await gasReserveAdapter.getAddress() : ethers.ZeroAddress,
    gasReserveConfiguration: gasReserve ? {
      owner: await gasReserve.owner(),
      developmentTreasury: await gasReserve.developmentTreasury(),
      operator: await gasReserve.operator(),
      keeper: await gasReserve.keeper(),
      adapter: await gasReserve.adapter(),
      minimumOperatorEthWei: (await gasReserve.minimumOperatorEth()).toString(),
      targetOperatorEthWei: (await gasReserve.targetOperatorEth()).toString(),
      maxWldPerRefillWei: (await gasReserve.maxWldPerRefill()).toString(),
      maxWldPerDayWei: (await gasReserve.maxWldPerDay()).toString(),
      cooldownSeconds: (await gasReserve.cooldownSeconds()).toString(),
      wldAllowanceToApprove: gasReserveWldAllowance.toString(),
      adapterSafeConfiguration: "PENDING: Safe must call configureGasReserve(reserve)",
      developmentTreasuryApproval: "PENDING: Development treasury EOA must approve the finite WLD allowance"
    } : null,
    gasReserveKeeperAutomation: gasReserve ? "NOT ENABLED: add the dedicated Keeper key as an encrypted GitHub Actions secret and explicitly enable the scheduled workflow" : "NOT DEPLOYED",
    landProgression: await progression.getAddress(),
    combatStatus: `${localWorldChainMainnetFork ? "SIMULATED ON LOCAL WORLD CHAIN MAINNET FORK" : network.name === "hardhat" ? "SIMULATED ON LOCAL FORK" : "WORLD CHAIN MAINNET"}; deterministic combat is active only during the configured season window`,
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
    const forkChainId = 480;
    const forkRpcUrl = process.env.WORLDCHAIN_MAINNET_FORK_URL || process.env.WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public";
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
      ? "Contract deployments and configuration transactions were mined only inside a local Hardhat fork of World Chain Mainnet. L1 data fees and operator fees were queried from the chain GasPriceOracle predeploy for every transaction; execution gas was repriced using live eth_feeHistory from the matching public network. The separate Uniswap v4 mock-token integration smoke test is reported independently and excluded from deployment fee totals. No signed transaction was broadcast to the public chain."
      : "World Chain Mainnet deployment report."
  };
  // Exercise the actual Uniswap v4 contracts on a local World Chain Mainnet fork.
  // This uses temporary mock ERC-20s and test-only parameters; it never touches live WLD/CLY or public chain state.
  if (localWorldChainMainnetFork) {
    const forkWld = await deployContract("MockWLD");
    const forkSeasonToken = await deployContract("MockWLD");
    const forkClock = await deployContract("MockSeasonLiquidityClock", [
      deployer.address,
      await forkSeasonToken.getAddress()
    ]);
    const forkNow = (await ethers.provider.getBlock("latest")).timestamp;
    // The initial seed must happen before the official season start.
    await (await forkClock.setStartTime(forkNow + 3600)).wait();
    await (await forkClock.setEndTime(forkNow + 7200)).wait();

    const minimumReserve = ethers.parseUnits(process.env.SEASON_TOKEN_MIN_POOL_RESERVE, 18);
    const hookDeployment = await deploySeasonLiquidityHook({
      poolManagerAddress: WORLDCHAIN_V4_MAINNET.poolManager,
      wldAddress: await forkWld.getAddress(),
      seasonTokenAddress: await forkSeasonToken.getAddress(),
      ownerAddress: deployer.address,
      minimumReserve
    });
    const forkLiquidity = await deployContract("SeasonLiquidityManager", [
      deployer.address,
      await forkWld.getAddress(),
      await forkClock.getAddress(),
      1,
      WORLDCHAIN_V4_MAINNET.poolManager,
      WORLDCHAIN_V4_MAINNET.positionManager,
      WORLDCHAIN_V4_MAINNET.permit2,
      await hookDeployment.hook.getAddress(),
      initialPoolTickLower,
      initialPoolTickUpper
    ]);
    await (await hookDeployment.hook.setPoolCreator(await forkLiquidity.getAddress())).wait();
    await (await forkWld.mint(await forkLiquidity.getAddress(), ethers.parseEther("1"))).wait();
    await (await forkSeasonToken.mint(await forkLiquidity.getAddress(), ethers.parseEther("20000000"))).wait();

    const forkDeadline = BigInt((await ethers.provider.getBlock("latest")).timestamp + 3600);
    await (await forkLiquidity.seedPool(forkDeadline)).wait();
    // Advance the fixture into the active season only after the pre-season seed.
    await (await forkClock.setActive(true)).wait();
    const forkPositionId = await forkLiquidity.positionTokenId();
    const forkPositionManager = new ethers.Contract(
      WORLDCHAIN_V4_MAINNET.positionManager,
      ["function ownerOf(uint256) view returns (address)", "function getPositionLiquidity(uint256) view returns (uint128)"],
      ethers.provider
    );
    if (
      (await forkPositionManager.ownerOf(forkPositionId)).toLowerCase() !== (await forkLiquidity.getAddress()).toLowerCase() ||
      (await forkPositionManager.getPositionLiquidity(forkPositionId)) === 0n ||
      (await hookDeployment.hook.trackedSeasonTokenInventory()) < minimumReserve
    ) {
      throw new Error("Dual-asset v4 seed or Hook inventory accounting failed on the local World Chain Mainnet fork.");
    }

    // Exercise the real PoolManager afterRemoveLiquidity callback: draining the
    // initial position must revert atomically while the reserve is configured.
    const initialPositionLiquidity = await forkPositionManager.getPositionLiquidity(forkPositionId);
    const reserveErrorSelector = ethers.id("ReserveWouldBeBreached(uint256,uint256)").slice(0, 10).toLowerCase();
    const wrappedErrorSelector = ethers.id("WrappedError(address,bytes4,bytes,bytes)").slice(0, 10).toLowerCase();
    const errorAbiCoder = ethers.AbiCoder.defaultAbiCoder();
    const containsReserveError = (data, depth = 0) => {
      if (typeof data !== "string" || !data.startsWith("0x") || depth > 4) return false;
      const selector = data.slice(0, 10).toLowerCase();
      if (selector === reserveErrorSelector) return true;
      if (selector !== wrappedErrorSelector) return false;
      try {
        const [, , reason, details] = errorAbiCoder.decode(
          ["address", "bytes4", "bytes", "bytes"],
          "0x" + data.slice(10)
        );
        return containsReserveError(reason, depth + 1) || containsReserveError(details, depth + 1);
      } catch {
        return false;
      }
    };
    let reserveRevertData = null;
    try {
      const removalTx = await forkLiquidity.decreaseLiquidity(
        initialPositionLiquidity, 0, 0, deployer.address, forkDeadline
      );
      await removalTx.wait();
      throw new Error("Hook reserve protection failed: full initial LP withdrawal unexpectedly succeeded.");
    } catch (error) {
      const candidates = [
        error.data,
        error.info?.error?.data,
        error.info?.error?.data?.data,
        error.error?.data,
        error.cause?.data
      ];
      reserveRevertData = candidates.find(containsReserveError) || null;
      if (!reserveRevertData) throw error;
    }
    if (
      !reserveRevertData ||
      (await hookDeployment.hook.trackedSeasonTokenInventory()) < minimumReserve ||
      (await forkPositionManager.getPositionLiquidity(forkPositionId)) !== initialPositionLiquidity
    ) {
      throw new Error("The real v4 Hook did not atomically preserve the initial LP position and configured reserve.");
    }

    const reporter = await deployContract("MockLiquiditySaleModule", [
      await forkWld.getAddress(),
      await forkLiquidity.getAddress()
    ]);
    await (await forkLiquidity.setSaleModule(await reporter.getAddress(), true)).wait();
    await (await forkWld.mint(await reporter.getAddress(), ethers.parseEther("0.50"))).wait();
    await (await reporter.report(10, ethers.parseEther("0.50"))).wait();
    const activePositionId = await forkLiquidity.activePositionTokenId();
    if (
      activePositionId === 0n ||
      (await forkPositionManager.ownerOf(activePositionId)).toLowerCase() !== (await forkLiquidity.getAddress()).toLowerCase() ||
      (await hookDeployment.hook.trackedSeasonTokenInventory()) < minimumReserve
    ) {
      throw new Error("Secondary LP contribution or Hook reserve accounting failed on the local World Chain Mainnet fork.");
    }

    // Configure the isolated fork manager and generate real fees in both pool currencies.
    await (await forkLiquidity.setCreatorTreasury(deployer.address)).wait();
    await (await forkLiquidity.setFeeAutomationKeeper(deployer.address)).wait();
    const feeTrader = await deployContract("MockSeasonV4FeeSwapTrader", [
      WORLDCHAIN_V4_MAINNET.poolManager,
      await forkWld.getAddress(),
      await forkSeasonToken.getAddress(),
      await hookDeployment.hook.getAddress()
    ]);
    const tradeWldAmount = ethers.parseEther("0.001");
    await (await forkWld.mint(deployer.address, tradeWldAmount)).wait();
    await (await forkWld.approve(await feeTrader.getAddress(), tradeWldAmount)).wait();
    const seasonTokensBought = await feeTrader.swapWldForSeasonToken.staticCall(tradeWldAmount, 1, forkDeadline);
    await (await feeTrader.swapWldForSeasonToken(tradeWldAmount, 1, forkDeadline)).wait();
    const seasonTokensSold = seasonTokensBought / 2n;
    if (seasonTokensSold === 0n) throw new Error("The fork fee test did not acquire season tokens for the reverse swap.");
    await (await forkSeasonToken.approve(await feeTrader.getAddress(), seasonTokensSold)).wait();
    await (await feeTrader.swapSeasonTokenForWld(seasonTokensSold, 1, forkDeadline)).wait();

    const beforeCreatorWld = await forkWld.balanceOf(deployer.address);
    const initialLiquidityBeforeFeeCollection = await forkPositionManager.getPositionLiquidity(forkPositionId);
    const activeLiquidityBeforeFeeCollection = await forkPositionManager.getPositionLiquidity(activePositionId);
    const feePreview = await forkLiquidity.collectDailyFees.staticCall(1, forkDeadline);
    if (feePreview[0] === 0n || feePreview[1] === 0n || feePreview[2] === 0n) {
      throw new Error("The real v4 fork swaps did not accrue both WLD and season-token LP fees.");
    }
    const feeCollectionTx = await forkLiquidity.collectDailyFees(1, forkDeadline);
    const feeCollectionReceipt = await feeCollectionTx.wait();
    const feeCollectionEvents = feeCollectionReceipt.logs.map(log => {
      try { return forkLiquidity.interface.parseLog(log); } catch { return null; }
    }).filter(event => event && event.name === "LiquidityFeesCollected");
    const expectedCreatorWld = feePreview[0] + feePreview[2];
    if (
      feeCollectionEvents.length !== 2 ||
      (await forkWld.balanceOf(deployer.address)) - beforeCreatorWld !== expectedCreatorWld ||
      (await forkPositionManager.getPositionLiquidity(forkPositionId)) !== initialLiquidityBeforeFeeCollection ||
      (await forkPositionManager.getPositionLiquidity(activePositionId)) !== activeLiquidityBeforeFeeCollection ||
      (await forkSeasonToken.balanceOf(await forkLiquidity.feeSettler())) !== 0n ||
      (await forkLiquidity.lastFeeCollectionAt()) === 0n
    ) {
      throw new Error("Daily LP fee collection, same-pool season-token conversion, creator payout or position preservation failed on the real v4 fork.");
    }
    const dailyFeeSettlement = {
      status: "success",
      transactionHash: feeCollectionReceipt.hash,
      wldFeesCollected: feePreview[0].toString(),
      seasonTokenFeesCollected: feePreview[1].toString(),
      wldFromSwap: feePreview[2].toString(),
      wldTransferredToCreator: expectedCreatorWld.toString(),
      positionsCollected: feeCollectionEvents.length
    };

    addresses.uniswapV4ForkIntegration = {
      status: "success",
      poolManager: WORLDCHAIN_V4_MAINNET.poolManager,
      positionManager: WORLDCHAIN_V4_MAINNET.positionManager,
      permit2: WORLDCHAIN_V4_MAINNET.permit2,
      hook: await hookDeployment.hook.getAddress(),
      initialPositionTokenId: forkPositionId.toString(),
      secondaryPositionTokenId: activePositionId.toString(),
      initialSeed: { wld: "1", seasonToken: "20000" },
      dailyFeeSettlement,
      minimumSeasonTokenReserve: minimumReserve.toString(),
      trackedSeasonTokenInventory: (await hookDeployment.hook.trackedSeasonTokenInventory()).toString(),
      note: "Actual Uniswap v4 PoolManager and PositionManager exercised on a local World Chain Mainnet fork with a CREATE2-mined reserve Hook, dual-asset initial seed and separate sales-driven secondary position. No public-chain transaction was broadcast."
    };
    console.log("Uniswap v4 fork integration: CREATE2 reserve Hook, dual seed and separate secondary LP contribution succeeded.");
  }

  if (liveWorldChainProvider) await liveWorldChainProvider.destroy();

  if (process.env.DEPLOYMENT_REPORT_PATH) {
    const reportPath = path.resolve(process.env.DEPLOYMENT_REPORT_PATH);
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(addresses, null, 2) + "\n", { mode: 0o600 });
    console.log("Deployment execution report written to", reportPath);
  }

  console.log(JSON.stringify(addresses, null, 2));
  console.log("Deployment is incomplete by design: both sales remain paused/not started; no mainnet deployment.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
