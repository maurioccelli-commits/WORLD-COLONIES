"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");
const { createSafeBatch, createSafeTransaction } = require("./safe-transaction-builder");
const { validateAdminOwner, validateSafeController } = require("./admin-owner-validation");

const SAFE_ABI = [
  "function getOwners() view returns(address[])",
  "function getThreshold() view returns(uint256)",
  "function getModulesPaginated(address,uint256) view returns(address[],address)"
];
const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function landPresaleDuration(uint256) view returns(uint64)",
  "function landPriceOf(uint256) view returns(uint256)",
  "function avatarPriceOf(uint256) view returns(uint256)",
  "function shieldPriceOf(uint256) view returns(uint256)",
  "function attackBoostPriceOf(uint256) view returns(uint256)",
  "function seasonLandNFT(uint256) view returns(address)",
  "function seasonAvatarNFT(uint256) view returns(address)",
  "function eventEngineForSeason(uint256) view returns(address)",
  "function setSeasonAvatarNFT(uint256 seasonId,address avatarNFT)",
  "function setSeasonRankingEngine(uint256 seasonId,address rankingEngine)",
  "function setSeasonEventEngine(uint256 seasonId,address eventEngine)",
  "function setSeasonModule(uint256 seasonId,address module,bool canMint,bool canMoveEligible)",
  "function setSeasonClosureModules(uint256 seasonId,address productionEngine,address prizeVault)",
  "function setSeasonLiquidityManager(uint256 seasonId,address liquidityManager)",
  "function configureLiquidityTreasury(uint256 seasonId,address treasury,uint256 mintCap)",
  "function mintLiquidityTreasury(uint256 seasonId,uint256 amount)",
];
const VAULT_ABI = [
  "function owner() view returns(address)",
  "function wld() view returns(address)",
  "function seasonManager() view returns(address)",
  "function MAX_WINNERS() view returns(uint256)",
  "function PRIZE_CLAIM_WINDOW() view returns(uint64)",
  "function setSaleAuthorization(address sale,bool authorized)",
  "function setAuthorizedFinalizer(uint256 seasonId,address finalizer,bool authorized)",
  "function setAuthorizedAuditor(uint256 seasonId,address auditor,bool authorized)"
];
const TOKEN_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function rankingEngine() view returns(address)",
  "function productionEngine() view returns(address)",
  "function productionFinalized() view returns(bool)",
  "function combatControllers(address) view returns(bool)",
  "function liquidityTreasuryConfigured() view returns(bool)",
  "function liquidityTreasury() view returns(address)",
  "function liquidityManager() view returns(address)",
  "function liquidityMintCap() view returns(uint256)",
  "function liquidityMinted() view returns(uint256)",
  "function liquidityReleased() view returns(uint256)"
];
const REGISTRY_ABI = ["function owner() view returns(address)"];
const NFT_CONFIG_ABI = [
  "function setAdminController(address controller)",
  "function owner() view returns(address)",
  "function sale() view returns(address)",
  "function playerRegistry() view returns(address)",
  "function seasonId() view returns(uint256)",
  "function seasonIdentityConfigured() view returns(bool)",
  "function transferOwnership(address newOwner)"
];
const PROGRESSION_CONFIG_ABI = ["function setAdminController(address controller)","function setProductionEngine(address)"];
const WORLDCHAIN_V4_MAINNET = {
  poolManager: "0xb1860d529182ac3bc1f51fa2abd56662b7d13f33",
  positionManager: "0xc585e0f504613b5fbf874f21af14c65260fb41fa",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3"
};

function parseRevenueSplit() {
  const names = ["REVENUE_PRIZE_BPS", "REVENUE_DEVELOPMENT_BPS", "REVENUE_CREATOR_BPS", "REVENUE_LIQUIDITY_BPS"];
  const defaults = [null, null, null, null];
  const values = names.map((name, index) => {
    const raw = process.env[name];
    const value = raw === undefined ? defaults[index] : Number(raw);
    if (value === null || !Number.isInteger(value) || value < 0) throw new Error(name + " must be explicitly configured; the single approved DApp revenue split must be passed explicitly at deployment.");
    return value;
  });
  const approved = [7250, 1250, 1000, 500];
  if (values.some((value, index) => value !== approved[index])) {
    throw new Error("All DApp revenue must exactly match the approved 72.5/12.5/10/5 distribution.");
  }
  return values;
}

async function requireCode(provider, address, label) {
  if (!ethers.isAddress(address) || (await provider.getCode(address)) === "0x") {
    throw new Error(label + " debe ser una dirección válida con contrato desplegado.");
  }
}
async function assertSafe(provider, address) {
  await requireCode(provider, address, "ADMIN_OWNER_ADDRESS");
  const safe = new ethers.Contract(address, SAFE_ABI, provider);
  const [owners, threshold] = await Promise.all([safe.getOwners(), safe.getThreshold()]);
  const [modules] = await safe.getModulesPaginated("0x0000000000000000000000000000000000000001", 10);
  if (owners.length < 1 || new Set(owners.map(x => x.toLowerCase())).size !== owners.length || BigInt(threshold) < 1n || BigInt(threshold) > BigInt(owners.length) || modules.length !== 0) {
    throw new Error("La Safe debe conservar propietarios únicos, un umbral válido y ningún módulo habilitado.");
  }
}
function outputPath(defaultName) {
  return process.env.SAFE_BATCH_OUTPUT
    ? path.resolve(process.env.SAFE_BATCH_OUTPUT)
    : path.join(__dirname, "..", "safe-batches", defaultName);
}
function assertOutputAvailable(defaultName) {
  const output = outputPath(defaultName);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.accessSync(path.dirname(output), fs.constants.W_OK);
  if (fs.existsSync(output)) throw new Error("El archivo de salida ya existe; no se desplegará nada para evitar duplicados: " + output);
  return output;
}
function writeBatch(batch, output) {
  fs.writeFileSync(output, JSON.stringify(batch, null, 2) + "\n", { flag: "wx" });
  console.log("Archivo Safe Transaction Builder creado:", output);
}
let activeDeploymentSigner = null;
async function deploy(name, args) {
  const factory = await ethers.getContractFactory(name, activeDeploymentSigner || undefined);
  const contract = await factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}


async function deploySeasonLiquidityHook({ poolManagerAddress, wldAddress, seasonTokenAddress, ownerAddress, minimumReserve }) {
  const create2Deployer = await deploy("SeasonLiquidityHookDeployer", []);
  const factory = await ethers.getContractFactory("SeasonLiquidityHook");
  const encodedConstructor = ethers.AbiCoder.defaultAbiCoder().encode(
    ["address", "address", "address", "address", "uint256"],
    [poolManagerAddress, wldAddress, seasonTokenAddress, ownerAddress, minimumReserve]
  );
  const initCode = ethers.concat([factory.bytecode, encodedConstructor]);
  const initCodeHash = ethers.keccak256(initCode);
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
  if (!salt || !hookAddress) throw new Error("No se pudo calcular una dirección CREATE2 válida para SeasonLiquidityHook.");
  await (await create2Deployer.deploy(salt, initCode)).wait();
  if ((await ethers.provider.getCode(hookAddress)) === "0x") {
    throw new Error("CREATE2 no desplegó SeasonLiquidityHook en la dirección calculada.");
  }
  return {
    hook: await ethers.getContractAt("SeasonLiquidityHook", hookAddress, activeDeploymentSigner || undefined),
    create2Deployer,
    salt
  };
}

async function main({ operator: operatorOverride } = {}) {
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  const publicWorldChainMainnet = chainId === 480;
  if (chainId !== 480) throw new Error("La preparación de módulos de temporada está limitada a World Chain Mainnet (480).");
  if (publicWorldChainMainnet &&
      (process.env.ALLOW_WORLDCHAIN_MAINNET_DEPLOYMENT !== "YES" ||
       process.env.WORLDCHAIN_MAINNET_DEPLOYMENT_CONFIRMATION !== "WORLD-COLONIES-REAL-SEASON")) {
    throw new Error("Mainnet bloqueada: faltan las dos confirmaciones explícitas de despliegue.");
  }
  const [defaultOperator] = await ethers.getSigners();
  const operator = operatorOverride || defaultOperator;
  if (!operator) throw new Error("Falta un signer operador para desplegar los contratos.");
  activeDeploymentSigner = operator;

  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS;
  const adminOwnerType = process.env.ADMIN_OWNER_TYPE;
  const adminSafeAddress = process.env.ADMIN_SAFE_ADDRESS;
  const adminSafeSignerAddress = process.env.ADMIN_SAFE_SIGNER_ADDRESS;
  if (publicWorldChainMainnet && (!adminOwnerAddress || adminOwnerType !== "eoa" || !adminSafeAddress || !adminSafeSignerAddress)) {
    throw new Error("Mainnet requiere ADMIN_OWNER_ADDRESS como EOA, ADMIN_OWNER_TYPE=eoa y la Safe/firmante configurados por separado.");
  }
  if (adminOwnerType !== "eoa" || !adminOwnerAddress) throw new Error("ADMIN_OWNER_ADDRESS debe ser la EOA controladora y ADMIN_OWNER_TYPE=eoa.");
  if (adminSafeSignerAddress?.toLowerCase() !== adminOwnerAddress.toLowerCase()) throw new Error("ADMIN_SAFE_SIGNER_ADDRESS debe coincidir con ADMIN_OWNER_ADDRESS.");
  await validateAdminOwner({address:adminOwnerAddress,provider:ethers.provider,ethers,ownerType:"eoa"});
  await validateSafeController({safeAddress:adminSafeAddress,expectedSigner:adminOwnerAddress,provider:ethers.provider,ethers});
  if (operator.address.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("La clave operadora debe ser la EOA indicada en ADMIN_OWNER_ADDRESS.");
  }
  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  const vaultAddress = process.env.PRIZE_VAULT_ADDRESS;
  const registryAddress = process.env.PLAYER_REGISTRY_ADDRESS;
  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  const developmentTreasury = process.env.DEVELOPMENT_TREASURY_ADDRESS;
  const creatorTreasury = process.env.CREATOR_TREASURY_ADDRESS;
  const seasonId = BigInt(process.env.SEASON_ID || "0");
  const revenueSplit = parseRevenueSplit();
  const avatarPriceWld = publicWorldChainMainnet ? process.env.COMBAT_AVATAR_PRICE_WLD : (process.env.COMBAT_AVATAR_PRICE_WLD || "2.5");
  if (publicWorldChainMainnet && (!process.env.LAND_PRICE_WLD || !avatarPriceWld)) {
    throw new Error("Mainnet requiere precios explícitos LAND_PRICE_WLD y COMBAT_AVATAR_PRICE_WLD aprobados para la temporada de prueba.");
  }
  const attackBoostPriceWld = process.env.ATTACK_BOOST_PRICE_WLD;
  if (!process.env.SHIELD_PRICE_WLD || !attackBoostPriceWld) throw new Error("SHIELD_PRICE_WLD y ATTACK_BOOST_PRICE_WLD deben definirse explícitamente: precio y utilidad ya aprobados; deben pasarse como parámetros de despliegue.");
  for (const [name, address] of [
    ["ADMIN_OWNER_ADDRESS", adminOwnerAddress], ["SEASON_MANAGER_ADDRESS", managerAddress],
    ["PRIZE_VAULT_ADDRESS", vaultAddress], ["PLAYER_REGISTRY_ADDRESS", registryAddress],
    ["WLD_TOKEN_ADDRESS", wldAddress], ["DEVELOPMENT_TREASURY_ADDRESS", developmentTreasury],
    ["CREATOR_TREASURY_ADDRESS", creatorTreasury]
  ]) {
    if (!address || !ethers.isAddress(address) || address === ethers.ZeroAddress) throw new Error(name + " debe ser una dirección EVM válida y no nula.");
  }
  for (const [name, address] of [["SEASON_MANAGER_ADDRESS", managerAddress], ["PRIZE_VAULT_ADDRESS", vaultAddress], ["PLAYER_REGISTRY_ADDRESS", registryAddress], ["WLD_TOKEN_ADDRESS", wldAddress]]) {
    await requireCode(ethers.provider, address, name);
  }
  const ownerIsSafe = false; // Contracts are owned by the controlling EOA; the Safe is validated separately.
  if (seasonId <= 0n) throw new Error("SEASON_ID debe ser el identificador confirmado de la temporada recién creada.");

  const batchOutput = ownerIsSafe ? assertOutputAvailable("configure-season-" + seasonId + ".json") : null;
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, ownerIsSafe ? ethers.provider : operator);
  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, ownerIsSafe ? ethers.provider : operator);
  const [managerOwner, vaultOwner, registryOwner, vaultWld, vaultManager, vaultMaxWinners, vaultClaimWindow, season, registeredLandNFT, registeredAvatarNFT, existingEventEngine, configuredLandPrice, configuredAvatarPrice, configuredShieldPrice, configuredAttackBoostPrice, configuredPresaleDuration] = await Promise.all([
    manager.owner(), vault.owner(), new ethers.Contract(registryAddress, REGISTRY_ABI, ethers.provider).owner(),
    vault.wld(), vault.seasonManager(), vault.MAX_WINNERS(), vault.PRIZE_CLAIM_WINDOW(),
    manager.seasons(seasonId), manager.seasonLandNFT(seasonId), manager.seasonAvatarNFT(seasonId),
    manager.eventEngineForSeason(seasonId), manager.landPriceOf(seasonId), manager.avatarPriceOf(seasonId),
    manager.shieldPriceOf(seasonId), manager.attackBoostPriceOf(seasonId), manager.landPresaleDuration(seasonId)
  ]);
  for (const [label, owner] of [["SeasonManager", managerOwner], ["MerklePrizeVault", vaultOwner], ["PlayerRegistry", registryOwner]]) {
    if (owner.toLowerCase() !== adminOwnerAddress.toLowerCase()) throw new Error(label + " no pertenece a ADMIN_OWNER_ADDRESS.");
  }
  if (vaultWld.toLowerCase() !== wldAddress.toLowerCase()) throw new Error("WLD_TOKEN_ADDRESS no coincide con MerklePrizeVault.wld().");
  if (vaultManager.toLowerCase() !== managerAddress.toLowerCase()) throw new Error("MerklePrizeVault no está vinculado al SeasonManager indicado.");
  if (vaultMaxWinners !== 100n || vaultClaimWindow !== 30n * 24n * 60n * 60n) throw new Error("MerklePrizeVault debe usar 100 posiciones y 30 días de claims desde su activación manual.");
  if (season.token === ethers.ZeroAddress) throw new Error("SEASON_ID no existe en SeasonManager.");
  if (registeredLandNFT !== ethers.ZeroAddress || registeredAvatarNFT !== ethers.ZeroAddress || existingEventEngine !== ethers.ZeroAddress) {
    throw new Error("La temporada ya tiene colecciones NFT o motor de eventos registrados. No se reutilizan ni reemplazan contratos.");
  }
  const latest = await ethers.provider.getBlock("latest");
  const minimumRemaining = BigInt(process.env.MIN_SEASON_SETUP_REMAINING_SECONDS || "3600");
  if (minimumRemaining < 900n) throw new Error("MIN_SEASON_SETUP_REMAINING_SECONDS no puede ser inferior a 15 minutos.");
  const requiredLeadTime = minimumRemaining + BigInt(configuredPresaleDuration);
  if (!latest || BigInt(season.startTime) <= BigInt(latest.timestamp) + requiredLeadTime) {
    throw new Error("No queda margen suficiente para completar el despliegue y la preventa configurada antes del inicio. Se requieren " + requiredLeadTime + " segundos.");
  }
  const token = new ethers.Contract(season.token, TOKEN_ABI, ethers.provider);
  const [tokenSeasonId, tokenManager, currentRanking, currentProduction, productionFinalized, liquidityTreasuryConfigured] = await Promise.all([
    token.seasonId(), token.seasonManager(), token.rankingEngine(), token.productionEngine(),
    token.productionFinalized(), token.liquidityTreasuryConfigured()
  ]);
  if (BigInt(tokenSeasonId) !== seasonId || tokenManager.toLowerCase() !== managerAddress.toLowerCase()) throw new Error("El token de temporada no coincide con el manager o seasonId indicado.");
  if (currentRanking !== ethers.ZeroAddress || currentProduction !== ethers.ZeroAddress || productionFinalized) {
    throw new Error("La temporada ya tiene configuración de ranking/producción/premios o fue finalizada. Se detiene para evitar duplicados.");
  }

  const landPrice = ethers.parseUnits(process.env.LAND_PRICE_WLD || "1", 18);
  const avatarPrice = ethers.parseUnits(avatarPriceWld || "2.5", 18);
  const shieldPrice = ethers.parseUnits(process.env.SHIELD_PRICE_WLD || "0.05", 18);
  const attackBoostPrice = ethers.parseUnits(attackBoostPriceWld || "0.05", 18);
  const productionRate = ethers.parseUnits(process.env.TOKENS_PER_LAND_PER_HOUR || "1", 18);
  if (landPrice <= 0n || avatarPrice <= 0n || shieldPrice <= 0n || attackBoostPrice <= 0n || productionRate <= 0n) throw new Error("Los precios de venta y la tasa de producción deben ser mayores que cero.");
  if (BigInt(configuredLandPrice) !== landPrice || BigInt(configuredAvatarPrice) !== avatarPrice ||
      BigInt(configuredShieldPrice) !== shieldPrice || BigInt(configuredAttackBoostPrice) !== attackBoostPrice) {
    throw new Error("Los cuatro precios de parcela/avatar/escudo/potenciador no coinciden con los valores configurados on-chain para esta temporada.");
  }

  console.log("Preflight correcto. Se desplegarán colecciones NFT, ventas y módulos exclusivos de la temporada.", {
    chainId, seasonId: seasonId.toString(), adminOwner: adminOwnerAddress,
    adminMode: ownerIsSafe ? "Safe" : "single-owner", operator: operator.address
  });

  // Every season receives fresh NFT contracts. Local IDs restart at 1 inside each collection.
  const land = await deploy("SeasonalLandNFT", [operator.address]);
  await (await land.configureSeasonIdentity(seasonId)).wait();
  await (await land.setPlayerRegistry(registryAddress)).wait();
  const avatarNFT = await deploy("CombatAvatarNFT", [operator.address]);
  await (await avatarNFT.configureSeasonIdentity(seasonId)).wait();
  await (await avatarNFT.setPlayerRegistry(registryAddress)).wait();

  const landSale = await deploy("SeasonalLandSale", [
    adminOwnerAddress, wldAddress, await land.getAddress(), managerAddress, vaultAddress,
    developmentTreasury, creatorTreasury, landPrice
  ]);
  await (await land.setSale(await landSale.getAddress())).wait();
  const avatarSale = await deploy("CombatAvatarSale", [
    adminOwnerAddress, wldAddress, await avatarNFT.getAddress(), managerAddress, vaultAddress,
    developmentTreasury, creatorTreasury, ethers.parseEther(avatarPriceWld)
  ]);
  await (await avatarNFT.setSale(await avatarSale.getAddress())).wait();

  const ranking = await deploy("RankingEngine", [managerAddress, seasonId, 100]);
  const production = await deploy("ProductionEngine", [await land.getAddress(), managerAddress, seasonId, productionRate]);
  const progression = await deploy("LandProgression", [
    await land.getAddress(), managerAddress, season.token, seasonId, adminOwnerAddress, ethers.ZeroAddress
  ]);
  const eventEngine = await deploy("SeasonEventEngine", [adminOwnerAddress, managerAddress]);
  const combat = await deploy("CombatEngine", [
    await land.getAddress(), await avatarNFT.getAddress(), managerAddress, await production.getAddress(),
    season.token, await progression.getAddress(), seasonId
  ]);
  const consumables = await deploy("CombatConsumables", [
    adminOwnerAddress, wldAddress, await land.getAddress(), managerAddress, vaultAddress,
    developmentTreasury, creatorTreasury, seasonId,
    shieldPrice,
    attackBoostPrice,
    ...revenueSplit
  ]);

  // Every season gets its own v4 Hook and SeasonLiquidityManager. The pool is NOT seeded here.
  const deployLiquidityManager = process.env.DEPLOY_SEASON_LIQUIDITY_MANAGER === "true";
  let liquidityTreasuryAddress = process.env.LIQUIDITY_TREASURY_ADDRESS || "";
  let liquidityManager = null;
  let liquidityHook = null;
  const seasonalLiquidityReserve = ethers.parseEther("20000000");
  if (deployLiquidityManager && liquidityTreasuryAddress) {
    throw new Error("No combines DEPLOY_SEASON_LIQUIDITY_MANAGER con LIQUIDITY_TREASURY_ADDRESS.");
  }
  if (publicWorldChainMainnet && !deployLiquidityManager && !liquidityTreasuryAddress) {
    throw new Error("Mainnet requiere desplegar el gestor de liquidez de esta temporada o indicar uno ya desplegado para el mismo seasonId.");
  }
  if (deployLiquidityManager) {
    if (liquidityTreasuryConfigured) {
      throw new Error("La tesorería de liquidez de esta temporada ya está configurada; no se reemplaza ni se vuelve a mintear.");
    }
    const poolManagerAddress = process.env.UNISWAP_V4_POOL_MANAGER_ADDRESS || WORLDCHAIN_V4_MAINNET.poolManager;
    const positionManagerAddress = process.env.UNISWAP_V4_POSITION_MANAGER_ADDRESS || WORLDCHAIN_V4_MAINNET.positionManager;
    const permit2Address = process.env.PERMIT2_ADDRESS || WORLDCHAIN_V4_MAINNET.permit2;
    for (const [name, address] of [
      ["UNISWAP_V4_POOL_MANAGER_ADDRESS", poolManagerAddress],
      ["UNISWAP_V4_POSITION_MANAGER_ADDRESS", positionManagerAddress],
      ["PERMIT2_ADDRESS", permit2Address]
    ]) await requireCode(ethers.provider, address, name);

    const minimumReserveText = process.env.SEASON_TOKEN_MIN_POOL_RESERVE;
    if (!minimumReserveText || !/^\d+(?:\.\d{1,18})?$/.test(minimumReserveText)) {
      throw new Error("SEASON_TOKEN_MIN_POOL_RESERVE debe configurarse explícitamente para esta temporada.");
    }
    const minimumReserve = ethers.parseEther(minimumReserveText);
    if (minimumReserve <= 0n || minimumReserve >= ethers.parseEther("20000")) {
      throw new Error("La reserva mínima debe ser positiva y menor que los 20.000 tokens del seed dual.");
    }
    const lowerText = process.env.INITIAL_POOL_TICK_LOWER;
    const upperText = process.env.INITIAL_POOL_TICK_UPPER;
    if (!/^-?\d+$/.test(lowerText || "") || !/^-?\d+$/.test(upperText || "")) {
      throw new Error("INITIAL_POOL_TICK_LOWER y INITIAL_POOL_TICK_UPPER deben configurarse explícitamente.");
    }
    const lowerTick = Number(lowerText);
    const upperTick = Number(upperText);
    if (!Number.isSafeInteger(lowerTick) || !Number.isSafeInteger(upperTick) ||
        lowerTick < -887272 || upperTick > 887272 || lowerTick >= upperTick ||
        lowerTick % 60 !== 0 || upperTick % 60 !== 0) {
      throw new Error("Los ticks iniciales deben estar ordenados, dentro de rango y ser múltiplos de 60.");
    }

    const hookDeployment = await deploySeasonLiquidityHook({
      poolManagerAddress,
      wldAddress,
      seasonTokenAddress: season.token,
      ownerAddress: adminOwnerAddress,
      minimumReserve
    });
    liquidityHook = hookDeployment.hook;
    liquidityManager = await deploy("SeasonLiquidityManager", [
      adminOwnerAddress, wldAddress, managerAddress, seasonId,
      poolManagerAddress, positionManagerAddress, permit2Address,
      await liquidityHook.getAddress(), lowerTick, upperTick
    ]);
    liquidityTreasuryAddress = await liquidityManager.getAddress();
    if (developmentTreasury.toLowerCase() === liquidityTreasuryAddress.toLowerCase()) {
      throw new Error("Development Treasury debe ser distinta del SeasonLiquidityManager.");
    }
    await (await liquidityManager.setCreatorTreasury(creatorTreasury)).wait();
    const keeper = process.env.KEEPER_ADDRESS;
    if (!keeper || !ethers.isAddress(keeper) || keeper === ethers.ZeroAddress) {
      throw new Error("KEEPER_ADDRESS debe ser la EOA dedicada a liquidar comisiones LP.");
    }
    await (await liquidityManager.setFeeAutomationKeeper(keeper)).wait();
    await (await liquidityHook.setPoolCreator(liquidityTreasuryAddress)).wait();
    const [configuredCreator, configuredKeeper, configuredHook, configuredPoolCreator, feeSettler] = await Promise.all([
      liquidityManager.creatorTreasury(), liquidityManager.feeAutomationKeeper(),
      liquidityManager.liquidityHook(), liquidityHook.poolCreator(), liquidityManager.feeSettler()
    ]);
    if (configuredCreator.toLowerCase() !== creatorTreasury.toLowerCase() ||
        configuredKeeper.toLowerCase() !== keeper.toLowerCase() ||
        configuredHook.toLowerCase() !== (await liquidityHook.getAddress()).toLowerCase() ||
        configuredPoolCreator.toLowerCase() !== liquidityTreasuryAddress.toLowerCase() ||
        (await ethers.provider.getCode(feeSettler)) === "0x") {
      throw new Error("No se verificó el owner wiring del Hook, el creator treasury, el Keeper o el fee settler.");
    }

    // Separate 20m season-token reserve; the 20k initial pool seed remains a later, explicit operation.
    // The full seasonal reserve stays in Development Treasury; the liquidity manager draws only
    // the exact amount required for the initial seed or each WLD-backed LP batch.
    await (await manager.configureLiquidityTreasury(seasonId, developmentTreasury, seasonalLiquidityReserve)).wait();
    await (await manager.mintLiquidityTreasury(seasonId, seasonalLiquidityReserve)).wait();
    const tokenWithLiquidity = new ethers.Contract(season.token, [
      "function liquidityTreasury() view returns(address)",
      "function liquidityManager() view returns(address)",
      "function liquidityMintCap() view returns(uint256)",
      "function liquidityMinted() view returns(uint256)",
      "function liquidityReleased() view returns(uint256)",
      "function balanceOf(address) view returns(uint256)"
    ], ethers.provider);
    const [configuredTreasury, configuredCap, mintedAmount, treasuryBalance, releasedAmount] = await Promise.all([
      tokenWithLiquidity.liquidityTreasury(), tokenWithLiquidity.liquidityMintCap(),
      tokenWithLiquidity.liquidityMinted(), tokenWithLiquidity.balanceOf(developmentTreasury),
      tokenWithLiquidity.liquidityReleased()
    ]);
    if (configuredTreasury.toLowerCase() !== developmentTreasury.toLowerCase() ||
        configuredCap !== seasonalLiquidityReserve || mintedAmount !== seasonalLiquidityReserve ||
        treasuryBalance !== seasonalLiquidityReserve || releasedAmount !== 0n) {
      throw new Error("No se verificó que los 20.000.000 tokens permanezcan en Development Treasury.");
    }
  } else if (liquidityTreasuryAddress) {
    await requireCode(ethers.provider, liquidityTreasuryAddress, "LIQUIDITY_TREASURY_ADDRESS");
    liquidityManager = new ethers.Contract(liquidityTreasuryAddress, [
      "function owner() view returns(address)",
      "function wld() view returns(address)",
      "function seasonToken() view returns(address)",
      "function seasonManager() view returns(address)",
      "function seasonId() view returns(uint256)",
      "function creatorTreasury() view returns(address)",
      "function feeAutomationKeeper() view returns(address)",
      "function feeSettler() view returns(address)",
      "function liquidityHook() view returns(address)",
      "function authorizedSaleModule(address) view returns(bool)",
      "function authorizedSeasonFinalizer() view returns(address)",
      "function setSaleModule(address,bool)",
      "function setSeasonFinalizer(address)",
      "function seedAutomationKeeper() view returns(address)",
      "function setSeedAutomationKeeper(address)"
    ], operator);
    const [liquidityOwner, liquidityWld, liquidityToken, liquiditySeasonManager, liquiditySeasonId,
      configuredCreator, configuredKeeper, feeSettler, existingHook] = await Promise.all([
      liquidityManager.owner(), liquidityManager.wld(), liquidityManager.seasonToken(),
      liquidityManager.seasonManager(), liquidityManager.seasonId(), liquidityManager.creatorTreasury(),
      liquidityManager.feeAutomationKeeper(), liquidityManager.feeSettler(), liquidityManager.liquidityHook()
    ]);
    const hookConfig = new ethers.Contract(existingHook, [
      "function poolCreator() view returns(address)",
      "function wld() view returns(address)",
      "function seasonToken() view returns(address)"
    ], ethers.provider);
    const [existingPoolCreator, hookWld, hookSeasonToken, reserveConfigured, reserveTreasury, reserveManager, reserveCap, reserveMinted] = await Promise.all([
      hookConfig.poolCreator(), hookConfig.wld(), hookConfig.seasonToken(),
      token.liquidityTreasuryConfigured(), token.liquidityTreasury(), token.liquidityManager(),
      token.liquidityMintCap(), token.liquidityMinted()
    ]);
    if (liquidityOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() ||
        liquidityWld.toLowerCase() !== wldAddress.toLowerCase() ||
        liquidityToken.toLowerCase() !== season.token.toLowerCase() ||
        liquiditySeasonManager.toLowerCase() !== managerAddress.toLowerCase() ||
        BigInt(liquiditySeasonId) !== seasonId ||
        configuredCreator.toLowerCase() !== creatorTreasury.toLowerCase() ||
        !process.env.KEEPER_ADDRESS || configuredKeeper.toLowerCase() !== process.env.KEEPER_ADDRESS.toLowerCase() ||
        hookWld.toLowerCase() !== wldAddress.toLowerCase() ||
        hookSeasonToken.toLowerCase() !== season.token.toLowerCase() ||
        existingPoolCreator.toLowerCase() !== liquidityTreasuryAddress.toLowerCase() ||
        !reserveConfigured || reserveTreasury.toLowerCase() !== developmentTreasury.toLowerCase() ||
        reserveManager.toLowerCase() !== liquidityTreasuryAddress.toLowerCase() ||
        reserveCap !== ethers.parseEther("20000000") || reserveMinted !== ethers.parseEther("20000000") ||
        (await ethers.provider.getCode(existingHook)) === "0x" ||
        (await ethers.provider.getCode(feeSettler)) === "0x") {
      throw new Error("El gestor existente no corresponde exactamente a esta temporada, token, WLD, owner, tesorería y Keeper.");
    }
  }

  const controller = await deploy("AdminAssetController", [
    adminOwnerAddress, registryAddress, await land.getAddress(), await avatarNFT.getAddress(),
    seasonId, await progression.getAddress()
  ]);

  // NFT owners become the season administrator after the operator completes one-time wiring.
  await (await land.transferOwnership(adminOwnerAddress)).wait();
  await (await avatarNFT.transferOwnership(adminOwnerAddress)).wait();

  const [landSeason, avatarSeason, landRegistry, avatarRegistry, configuredLandSale, configuredAvatarSale,
    controllerLand, controllerAvatar, controllerRegistry, progressionOwner, progressionSeason, progressionLand,
    productionLand, productionSeason, combatLand, combatAvatar, combatSeason, consumablesLand, consumablesSeason] = await Promise.all([
    land.seasonId(), avatarNFT.seasonId(), land.playerRegistry(), avatarNFT.playerRegistry(),
    land.sale(), avatarNFT.sale(), controller.landNFT(), controller.avatarNFT(), controller.registry(),
    progression.owner(), progression.seasonId(), progression.landNFT(), production.landNFT(), production.seasonId(),
    combat.landNFT(), combat.avatarNFT(), combat.seasonId(), consumables.landNFT(), consumables.seasonId()
  ]);
  if (
    landSeason !== seasonId || avatarSeason !== seasonId || landRegistry.toLowerCase() !== registryAddress.toLowerCase() ||
    avatarRegistry.toLowerCase() !== registryAddress.toLowerCase() || configuredLandSale.toLowerCase() !== (await landSale.getAddress()).toLowerCase() ||
    configuredAvatarSale.toLowerCase() !== (await avatarSale.getAddress()).toLowerCase() ||
    controllerLand.toLowerCase() !== (await land.getAddress()).toLowerCase() ||
    controllerAvatar.toLowerCase() !== (await avatarNFT.getAddress()).toLowerCase() ||
    controllerRegistry.toLowerCase() !== registryAddress.toLowerCase() ||
    progressionOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() || progressionSeason !== seasonId ||
    progressionLand.toLowerCase() !== (await land.getAddress()).toLowerCase() ||
    productionLand.toLowerCase() !== (await land.getAddress()).toLowerCase() || productionSeason !== seasonId ||
    combatLand.toLowerCase() !== (await land.getAddress()).toLowerCase() ||
    combatAvatar.toLowerCase() !== (await avatarNFT.getAddress()).toLowerCase() || combatSeason !== seasonId ||
    consumablesLand.toLowerCase() !== (await land.getAddress()).toLowerCase() || consumablesSeason !== seasonId
  ) throw new Error("La verificación posterior al despliegue no coincide. No se prepara la configuración Safe.");

  const managerInterface = new ethers.Interface(MANAGER_ABI);
  const vaultInterface = new ethers.Interface(VAULT_ABI);
  const landInterface = new ethers.Interface(NFT_CONFIG_ABI);
  const avatarInterface = new ethers.Interface(NFT_CONFIG_ABI);
  const progressionInterface = new ethers.Interface(PROGRESSION_CONFIG_ABI);
  const rankingAddress = await ranking.getAddress();
  const productionAddress = await production.getAddress();
  const progressionAddress = await progression.getAddress();
  const eventAddress = await eventEngine.getAddress();
  const combatAddress = await combat.getAddress();
  const consumablesAddress = await consumables.getAddress();
  const controllerAddress = await controller.getAddress();
  const landAddress = await land.getAddress();
  const avatarAddress = await avatarNFT.getAddress();
  const landSaleAddress = await landSale.getAddress();
  const avatarSaleAddress = await avatarSale.getAddress();

  const merkleFinalizerAddress = process.env.MERKLE_FINALIZER_ADDRESS || "";
  const merkleAuditorAddress = process.env.MERKLE_AUDITOR_ADDRESS || "";
  if (Boolean(merkleFinalizerAddress) !== Boolean(merkleAuditorAddress)) {
    throw new Error("MERKLE_FINALIZER_ADDRESS y MERKLE_AUDITOR_ADDRESS deben configurarse juntos para habilitar el flujo Merkle automático.");
  }
  if (merkleFinalizerAddress) {
    if (!ethers.isAddress(merkleFinalizerAddress) || !ethers.isAddress(merkleAuditorAddress) ||
        merkleFinalizerAddress.toLowerCase() === merkleAuditorAddress.toLowerCase() ||
        merkleFinalizerAddress === ethers.ZeroAddress || merkleAuditorAddress === ethers.ZeroAddress) {
      throw new Error("El finalizer y el auditor Merkle deben ser dos EOAs distintas y válidas.");
    }
    const [finalizerCode, auditorCode] = await Promise.all([
      ethers.provider.getCode(merkleFinalizerAddress), ethers.provider.getCode(merkleAuditorAddress)
    ]);
    if (finalizerCode !== "0x" || auditorCode !== "0x") {
      throw new Error("MERKLE_FINALIZER_ADDRESS y MERKLE_AUDITOR_ADDRESS deben ser EOAs sin código de contrato.");
    }
  }

  const lifecycleKeeperAddress = process.env.OPERATOR_ADDRESS || "";
  if (liquidityTreasuryAddress) {
    if (!ethers.isAddress(lifecycleKeeperAddress) || lifecycleKeeperAddress === ethers.ZeroAddress ||
        (await ethers.provider.getCode(lifecycleKeeperAddress)) !== "0x") {
      throw new Error("OPERATOR_ADDRESS debe ser una EOA válida para autorizar la siembra automática del pool.");
    }
  }

  const productionInterface = new ethers.Interface(["function setLandProgression(address)"]);
  const consumablesInterface = new ethers.Interface(["function setCombatEngine(address)","function setLiquidityTreasury(address)"]);
  const combatInterface = new ethers.Interface(["function setConsumables(address)"]);
  const transactions = [
    createSafeTransaction(managerAddress, managerInterface, "setSeasonAvatarNFT", [seasonId.toString(), avatarAddress]),
    createSafeTransaction(productionAddress, productionInterface, "setLandProgression", [progressionAddress]),
    createSafeTransaction(progressionAddress, progressionInterface, "setProductionEngine", [productionAddress]),
    createSafeTransaction(vaultAddress, vaultInterface, "setSaleAuthorization", [landSaleAddress, true]),
    createSafeTransaction(vaultAddress, vaultInterface, "setSaleAuthorization", [avatarSaleAddress, true]),
    createSafeTransaction(landAddress, landInterface, "setAdminController", [controllerAddress]),
    createSafeTransaction(avatarAddress, avatarInterface, "setAdminController", [controllerAddress]),
    createSafeTransaction(progressionAddress, progressionInterface, "setAdminController", [controllerAddress]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonRankingEngine", [seasonId.toString(), rankingAddress]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonEventEngine", [seasonId.toString(), eventAddress]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonModule", [seasonId.toString(), productionAddress, true, false]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonModule", [seasonId.toString(), progressionAddress, false, true]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonModule", [seasonId.toString(), combatAddress, false, true]),
    createSafeTransaction(vaultAddress, vaultInterface, "setSaleAuthorization", [consumablesAddress, true]),
    createSafeTransaction(consumablesAddress, consumablesInterface, "setCombatEngine", [combatAddress]),
    createSafeTransaction(combatAddress, combatInterface, "setConsumables", [consumablesAddress]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonClosureModules", [seasonId.toString(), productionAddress, vaultAddress]),
    ...(merkleFinalizerAddress ? [
      createSafeTransaction(vaultAddress, vaultInterface, "setAuthorizedFinalizer", [seasonId.toString(), merkleFinalizerAddress, true]),
      createSafeTransaction(vaultAddress, vaultInterface, "setAuthorizedAuditor", [seasonId.toString(), merkleAuditorAddress, true])
    ] : [])
  ];
  if (liquidityTreasuryAddress) {
    const liquidityInterface = new ethers.Interface(["function setLiquidityTreasury(address)"]);
    // Authorize every sale module before setLiquidityTreasury can flush any pre-existing accrued sales.
    transactions.push(createSafeTransaction(liquidityTreasuryAddress, new ethers.Interface(["function setSaleModule(address,bool)"]), "setSaleModule", [landSaleAddress, true]));
    transactions.push(createSafeTransaction(liquidityTreasuryAddress, new ethers.Interface(["function setSaleModule(address,bool)"]), "setSaleModule", [avatarSaleAddress, true]));
    transactions.push(createSafeTransaction(liquidityTreasuryAddress, new ethers.Interface(["function setSaleModule(address,bool)"]), "setSaleModule", [consumablesAddress, true]));
    transactions.push(createSafeTransaction(liquidityTreasuryAddress, new ethers.Interface(["function setSeedAutomationKeeper(address)"]), "setSeedAutomationKeeper", [lifecycleKeeperAddress]));
    transactions.push(createSafeTransaction(landSaleAddress, liquidityInterface, "setLiquidityTreasury", [liquidityTreasuryAddress]));
    transactions.push(createSafeTransaction(avatarSaleAddress, liquidityInterface, "setLiquidityTreasury", [liquidityTreasuryAddress]));
    transactions.push(createSafeTransaction(consumablesAddress, consumablesInterface, "setLiquidityTreasury", [liquidityTreasuryAddress]));
    transactions.push(createSafeTransaction(managerAddress, managerInterface, "setSeasonLiquidityManager", [seasonId.toString(), liquidityTreasuryAddress]));
  }

  if (ownerIsSafe) {
    const batch = createSafeBatch({
      chainId, safeAddress: adminOwnerAddress, creatorAddress: operator.address,
      name: "WORLD COLONIES · Desplegar y configurar temporada " + seasonId,
      description: transactions.length + " operaciones administrativas: registrar avatar NFT, autorizar ventas y consumibles, enlazar controladores, vincular progresión con producción, configurar ranking/eventos/producción/combate, activar escudos y potenciadores, destino de liquidez opcional y cierre. Requiere las firmas que establezca el umbral vigente de la Safe.",
      transactions
    });
    writeBatch(batch, batchOutput);
  } else {
    await (await manager.setSeasonAvatarNFT(seasonId, avatarAddress)).wait();
    await (await vault.setSaleAuthorization(landSaleAddress, true)).wait();
    await (await vault.setSaleAuthorization(avatarSaleAddress, true)).wait();
    await (await land.setAdminController(controllerAddress)).wait();
    await (await avatarNFT.setAdminController(controllerAddress)).wait();
    await (await progression.setAdminController(controllerAddress)).wait();
    await (await production.setLandProgression(progressionAddress)).wait();
    await (await progression.setProductionEngine(productionAddress)).wait();
    await (await manager.setSeasonRankingEngine(seasonId, rankingAddress)).wait();
    await (await manager.setSeasonEventEngine(seasonId, eventAddress)).wait();
    await (await manager.setSeasonModule(seasonId, productionAddress, true, false)).wait();
    await (await manager.setSeasonModule(seasonId, progressionAddress, false, true)).wait();
    await (await manager.setSeasonModule(seasonId, combatAddress, false, true)).wait();
    await (await vault.setSaleAuthorization(consumablesAddress, true)).wait();
    await (await consumables.setCombatEngine(combatAddress)).wait();
    await (await combat.setConsumables(consumablesAddress)).wait();
    await (await manager.setSeasonClosureModules(seasonId, productionAddress, vaultAddress)).wait();
    if (merkleFinalizerAddress) {
      await (await vault.setAuthorizedFinalizer(seasonId, merkleFinalizerAddress, true)).wait();
      await (await vault.setAuthorizedAuditor(seasonId, merkleAuditorAddress, true)).wait();
    }
    if (liquidityTreasuryAddress) {
      await (await manager.setSeasonLiquidityManager(seasonId, liquidityTreasuryAddress)).wait();
      // Authorize before forwarding accrued units, because setLiquidityTreasury calls recordSaleUnits.
      await (await liquidityManager.setSaleModule(landSaleAddress, true)).wait();
      await (await liquidityManager.setSaleModule(avatarSaleAddress, true)).wait();
      await (await liquidityManager.setSaleModule(consumablesAddress, true)).wait();
      await (await landSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
      await (await avatarSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
      await (await consumables.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
      await (await liquidityManager.setSeasonFinalizer(productionAddress)).wait();
      await (await liquidityManager.setSeedAutomationKeeper(lifecycleKeeperAddress)).wait();
      await (await production.setLiquidityManager(liquidityTreasuryAddress)).wait();
      const [landAuthorized, avatarAuthorized, consumablesAuthorized, finalizer, productionLiquidityManager] = await Promise.all([
        liquidityManager.authorizedSaleModule(landSaleAddress),
        liquidityManager.authorizedSaleModule(avatarSaleAddress),
        liquidityManager.authorizedSaleModule(consumablesAddress),
        liquidityManager.authorizedSeasonFinalizer(),
        production.liquidityManager()
      ]);
      if (!landAuthorized || !avatarAuthorized || !consumablesAuthorized ||
          finalizer.toLowerCase() !== productionAddress.toLowerCase() ||
          productionLiquidityManager.toLowerCase() !== liquidityTreasuryAddress.toLowerCase()) {
        throw new Error("El wiring de módulos comerciales y cierre de liquidez no quedó verificado on-chain.");
      }
    }
    if (!(await token.combatControllers(combatAddress))) throw new Error("CombatEngine no quedó autorizado como controlador de combate de la temporada.");
    console.log("Configuración de temporada ejecutada directamente por la billetera propietaria.");
  }

  const deploymentSummary = {
    chainId, seasonId: seasonId.toString(), seasonToken: season.token,
    seasonStart: Number(season.startTime), seasonEnd: Number(season.endTime),
    adminOwner: adminOwnerAddress, adminMode: ownerIsSafe ? "Safe" : "single-owner",
    deployedBy: operator.address,
    liquidityManager: liquidityManager ? await liquidityManager.getAddress() : null,
    liquidityHook: liquidityHook ? await liquidityHook.getAddress() : null,
    liquidityFeeSettler: liquidityManager ? await liquidityManager.feeSettler() : null,
    seedAutomationKeeper: liquidityManager ? lifecycleKeeperAddress : null,
    initialPoolSeedStatus: "PENDING_LIFECYCLE_KEEPER_AFTER_SAFE_AUTHORIZATION_AND_1_WLD_FUNDING",
    collections: {
      landNFT: landAddress, avatarNFT: avatarAddress,
      landCollection: "PLOT S" + seasonId, avatarCollection: "AVATAR S" + seasonId
    },
    sales: { landSale: landSaleAddress, avatarSale: avatarSaleAddress, landPriceWld: process.env.LAND_PRICE_WLD || "1", avatarPriceWld, landPresaleDurationSeconds: configuredPresaleDuration.toString() },
    adminAssetController: controllerAddress,
    contracts: {
      rankingEngine: rankingAddress, productionEngine: productionAddress,
      landProgression: progressionAddress, seasonEventEngine: eventAddress, combatEngine: combatAddress,
      combatConsumables: consumablesAddress
    },
    productionTokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "1",
    safeBatchTransactions: ownerIsSafe ? transactions.length : 0,
    broadcastAdministrativeTransactions: !ownerIsSafe
  };
  console.log(JSON.stringify(deploymentSummary, null, 2));
  if (ownerIsSafe) console.log("Los contratos nuevos están desplegados; importá el JSON en Safe Transaction Builder y ejecutalo con el umbral de firmas configurado. Después, el lifecycle Keeper sembrará el pool y abrirá las ventas automáticamente cuando estén completos los fondos y el calendario.");
  else console.log("Los contratos de la temporada quedaron desplegados y configurados. El lifecycle Keeper sembrará el pool y abrirá las ventas automáticamente cuando estén completos los fondos y el calendario.");
  return deploymentSummary;
}

if (require.main === module) {
  main().catch(error => {
    console.error("No se pudo desplegar/preparar la temporada:", error.shortMessage || error.message || error);
    process.exitCode = 1;
  });
} else {
  module.exports = { main };
}