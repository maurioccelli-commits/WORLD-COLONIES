"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");
const { createSafeBatch, createSafeTransaction } = require("./safe-transaction-builder");

const APPROVED_PRIZE_SCHEDULE_BPS = [2000, 1500, 1000, 800, 700, 600, 500, 400, 300, 200, ...Array(10).fill(150), ...Array(10).fill(50)];
const SAFE_ABI = [
  "function getOwners() view returns(address[])",
  "function getThreshold() view returns(uint256)",
  "function getModulesPaginated(address,uint256) view returns(address[],address)"
];
const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function setSeasonRankingEngine(uint256 seasonId,address rankingEngine)",
  "function setSeasonEventEngine(uint256 seasonId,address eventEngine)",
  "function eventEngineForSeason(uint256 seasonId) view returns(address)",
  "function seasonLandNFT(uint256 seasonId) view returns(address)",
  "function seasonAvatarNFT(uint256 seasonId) view returns(address)",
  "function setSeasonAvatarNFT(uint256 seasonId,address avatarNFT)",
  "function setSeasonModule(uint256 seasonId,address module,bool canMint,bool canMoveEligible)",
  "function setSeasonClosureModules(uint256 seasonId,address productionEngine,address prizeVault)"
];
const VAULT_ABI = [
  "function owner() view returns(address)",
  "function rankingEngineOf(uint256) view returns(address)",
  "function scheduleConfigured(uint256) view returns(bool)",
  "function setRankingEngine(uint256 seasonId,address rankingEngine)",
  "function setPrizeSchedule(uint256 seasonId,uint16[] sharesBps)"
];
const TOKEN_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function rankingEngine() view returns(address)",
  "function productionEngine() view returns(address)",
  "function productionFinalized() view returns(bool)"
];
const CONTROLLER_ABI = [
  "function owner() view returns(address)",
  "function landNFT() view returns(address)",
  "function avatarNFT() view returns(address)",
  "function registry() view returns(address)",
  "function progressionForSeason(uint256) view returns(address)",
  "function setSeasonProgression(uint256 seasonId,address progression)"
];

async function requireCode(provider, address, label) {
  if (!ethers.isAddress(address) || (await provider.getCode(address)) === "0x") {
    throw new Error(label + " no es una dirección válida con contrato desplegado.");
  }
}
async function assertSafe(provider, adminOwnerAddress) {
  await requireCode(provider, adminOwnerAddress, "ADMIN_OWNER_ADDRESS");
  const safe = new ethers.Contract(adminOwnerAddress, SAFE_ABI, provider);
  const [owners, threshold] = await Promise.all([safe.getOwners(), safe.getThreshold()]);
  const [modules] = await safe.getModulesPaginated("0x0000000000000000000000000000000000000001", 10);
  if (owners.length !== 3 || new Set(owners.map(x => x.toLowerCase())).size !== 3 || BigInt(threshold) !== 2n || modules.length !== 0) {
    throw new Error("La Safe debe conservar exactamente 3 firmantes, umbral 2 y ningún módulo habilitado.");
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
async function deploy(name, args) {
  const factory = await ethers.getContractFactory(name);
  const contract = await factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 4801) throw new Error("El despliegue de módulos está limitado a World Chain Sepolia (4801). Mainnet bloqueada.");
  const [operator] = await ethers.getSigners();
  if (!operator) throw new Error("Falta DEPLOYER_PRIVATE_KEY para desplegar los módulos sin privilegios administrativos.");

  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || operator.address;
  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  const vaultAddress = process.env.PRIZE_VAULT_ADDRESS;
  const landAddress = process.env.LAND_NFT_ADDRESS;
  const avatarAddress = process.env.AVATAR_NFT_ADDRESS || process.env.COMBAT_AVATAR_NFT_ADDRESS;
  const registryAddress = process.env.PLAYER_REGISTRY_ADDRESS;
  const controllerAddress = process.env.ADMIN_ASSET_CONTROLLER_ADDRESS;
  const seasonId = BigInt(process.env.SEASON_ID || "0");
  for (const [name, address] of [["ADMIN_OWNER_ADDRESS", adminOwnerAddress], ["SEASON_MANAGER_ADDRESS", managerAddress], ["PRIZE_VAULT_ADDRESS", vaultAddress], ["LAND_NFT_ADDRESS", landAddress], ["AVATAR_NFT_ADDRESS", avatarAddress], ["PLAYER_REGISTRY_ADDRESS", registryAddress], ["ADMIN_ASSET_CONTROLLER_ADDRESS", controllerAddress]]) {
    if (!address || !ethers.isAddress(address)) throw new Error(name + " debe ser una dirección válida.");
    if (name !== "ADMIN_OWNER_ADDRESS") await requireCode(ethers.provider, address, name);
  }
  const ownerIsSafe = (await ethers.provider.getCode(adminOwnerAddress)) !== "0x";
  if (ownerIsSafe) await assertSafe(ethers.provider, adminOwnerAddress);
  else if (operator.address.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("Para administración individual, el operador debe ser la billetera propietaria indicada por ADMIN_OWNER_ADDRESS.");
  }
  if (seasonId <= 0n) throw new Error("SEASON_ID debe ser el identificador confirmado de la temporada recién creada.");

  const adminRunner = ownerIsSafe ? ethers.provider : operator;
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, adminRunner);
  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, adminRunner);
  const controller = new ethers.Contract(controllerAddress, CONTROLLER_ABI, adminRunner);
  const batchOutput = ownerIsSafe ? assertOutputAvailable("configure-season-" + seasonId + ".json") : null;
  const [managerOwner, vaultOwner, controllerOwner, controllerLand, controllerAvatar, controllerRegistry, existingProgression, existingEventEngine, season] = await Promise.all([
    manager.owner(), vault.owner(), controller.owner(), controller.landNFT(), controller.avatarNFT(), controller.registry(),
    controller.progressionForSeason(seasonId), manager.eventEngineForSeason(seasonId), manager.seasons(seasonId)
  ]);
  for (const [label, owner] of [["SeasonManager", managerOwner], ["PrizeVault", vaultOwner], ["AdminAssetController", controllerOwner]]) {
    if (owner.toLowerCase() !== adminOwnerAddress.toLowerCase()) throw new Error(label + " no pertenece a ADMIN_OWNER_ADDRESS.");
  }
  if (
    controllerLand.toLowerCase() !== landAddress.toLowerCase() ||
    controllerAvatar.toLowerCase() !== avatarAddress.toLowerCase() ||
    controllerRegistry.toLowerCase() !== registryAddress.toLowerCase()
  ) throw new Error("Las direcciones de NFT y registro del controlador no coinciden con la configuración.");
  const registryAbi = [
    "function playerRegistry() view returns(address)",
    "function seasonId() view returns(uint256)",
    "function seasonIdentityConfigured() view returns(bool)"
  ];
  const [landRegistry, avatarRegistry, landSeasonId, avatarSeasonId, landIdentityConfigured, avatarIdentityConfigured, registeredLandNFT, registeredAvatarNFT] = await Promise.all([
    new ethers.Contract(landAddress, registryAbi, ethers.provider).playerRegistry(),
    new ethers.Contract(avatarAddress, registryAbi, ethers.provider).playerRegistry(),
    new ethers.Contract(landAddress, registryAbi, ethers.provider).seasonId(),
    new ethers.Contract(avatarAddress, registryAbi, ethers.provider).seasonId(),
    new ethers.Contract(landAddress, registryAbi, ethers.provider).seasonIdentityConfigured(),
    new ethers.Contract(avatarAddress, registryAbi, ethers.provider).seasonIdentityConfigured(),
    manager.seasonLandNFT(seasonId), manager.seasonAvatarNFT(seasonId)
  ]);
  if (landRegistry.toLowerCase() !== registryAddress.toLowerCase() || avatarRegistry.toLowerCase() !== registryAddress.toLowerCase()) {
    throw new Error("Los NFT no usan el PlayerRegistry indicado.");
  }
  if (!landIdentityConfigured || !avatarIdentityConfigured || BigInt(landSeasonId) !== seasonId || BigInt(avatarSeasonId) !== seasonId) {
    throw new Error("Los NFT deben ser colecciones nuevas, configuradas con el ID exacto de esta temporada; no se permite reutilizar colecciones anteriores.");
  }
  if ((registeredLandNFT !== ethers.ZeroAddress && registeredLandNFT.toLowerCase() !== landAddress.toLowerCase()) ||
      (registeredAvatarNFT !== ethers.ZeroAddress && registeredAvatarNFT.toLowerCase() !== avatarAddress.toLowerCase())) {
    throw new Error("SeasonManager ya tiene registrada otra colección NFT para esta temporada; no se permite reemplazarla ni reutilizarla.");
  }
  if (existingProgression !== ethers.ZeroAddress) throw new Error("Esta temporada ya tiene una progresión configurada en AdminAssetController.");
  if (existingEventEngine !== ethers.ZeroAddress) throw new Error("Esta temporada ya tiene un motor de eventos configurado.");
  if (season.token === ethers.ZeroAddress) throw new Error("SEASON_ID no existe en SeasonManager.");
  const latest = await ethers.provider.getBlock("latest");
  const minimumRemaining = BigInt(process.env.MIN_SEASON_SETUP_REMAINING_SECONDS || "3600");
  if (minimumRemaining < 900n) throw new Error("MIN_SEASON_SETUP_REMAINING_SECONDS no puede ser inferior a 15 minutos.");
  if (!latest || BigInt(season.startTime) <= BigInt(latest.timestamp) + minimumRemaining) {
    throw new Error("La temporada ya comenzó o no queda margen suficiente para desplegar y configurar. Se requiere al menos " + minimumRemaining + " segundos.");
  }
  const token = new ethers.Contract(season.token, TOKEN_ABI, ethers.provider);
  const [tokenSeasonId, tokenManager, currentRanking, currentProduction, productionFinalized, vaultRanking, scheduleConfigured] = await Promise.all([
    token.seasonId(), token.seasonManager(), token.rankingEngine(), token.productionEngine(),
    token.productionFinalized(), vault.rankingEngineOf(seasonId), vault.scheduleConfigured(seasonId)
  ]);
  if (BigInt(tokenSeasonId) !== seasonId || tokenManager.toLowerCase() !== managerAddress.toLowerCase()) throw new Error("El token de temporada no coincide con el manager o seasonId indicado.");
  if (
    currentRanking !== ethers.ZeroAddress || currentProduction !== ethers.ZeroAddress ||
    vaultRanking !== ethers.ZeroAddress || scheduleConfigured || productionFinalized
  ) {
    throw new Error("La temporada ya tiene configuración de ranking/producción/premios o fue finalizada. Se detiene para evitar duplicados.");
  }

  const productionRate = ethers.parseUnits(process.env.TOKENS_PER_LAND_PER_HOUR || "10", 18);
  if (productionRate <= 0n) throw new Error("TOKENS_PER_LAND_PER_HOUR debe ser mayor que cero.");

  console.log("Preflight correcto. Se desplegarán cinco contratos y se configurarán bajo el propietario actual.", {
    chainId: 4801, seasonId: seasonId.toString(), adminOwner: adminOwnerAddress, adminMode: ownerIsSafe ? "Safe" : "single-owner", operator: operator.address
  });
  const ranking = await deploy("RankingEngine", [managerAddress, seasonId, 30]);
  console.log("RankingEngine desplegado:", await ranking.getAddress());
  const production = await deploy("ProductionEngine", [landAddress, managerAddress, seasonId, productionRate]);
  console.log("ProductionEngine desplegado:", await production.getAddress());
  const progression = await deploy("LandProgression", [landAddress, managerAddress, season.token, seasonId, adminOwnerAddress, controllerAddress]);
  console.log("LandProgression desplegado:", await progression.getAddress());
  // One immutable event calendar per season; ProductionEngine applies its
  // interval-weighted multipliers to every claim and final settlement.
  const eventEngine = await deploy("SeasonEventEngine", [adminOwnerAddress, managerAddress]);
  console.log("SeasonEventEngine desplegado:", await eventEngine.getAddress());
  const combat = await deploy("CombatEngine", [
    landAddress, avatarAddress, managerAddress, await production.getAddress(),
    season.token, await progression.getAddress(), seasonId
  ]);
  console.log("CombatEngine desplegado:", await combat.getAddress());

  const [rankingManager, rankingSeason, productionLand, productionSeason, progressionOwner, progressionController,
    combatLand, combatAvatar, combatManager, combatProduction, combatToken, combatProgression, combatSeason] = await Promise.all([
    ranking.seasonManager(), ranking.seasonId(), production.landNFT(), production.seasonId(), progression.owner(), progression.adminController(),
    combat.landNFT(), combat.avatarNFT(), combat.seasonManager(), combat.productionEngine(), combat.seasonToken(),
    combat.landProgression(), combat.seasonId()
  ]);
  if (
    rankingManager.toLowerCase() !== managerAddress.toLowerCase() || BigInt(rankingSeason) !== seasonId ||
    productionLand.toLowerCase() !== landAddress.toLowerCase() || BigInt(productionSeason) !== seasonId ||
    progressionOwner.toLowerCase() !== adminOwnerAddress.toLowerCase() || progressionController.toLowerCase() !== controllerAddress.toLowerCase() ||
    combatLand.toLowerCase() !== landAddress.toLowerCase() || combatAvatar.toLowerCase() !== avatarAddress.toLowerCase() ||
    combatManager.toLowerCase() !== managerAddress.toLowerCase() || combatProduction.toLowerCase() !== (await production.getAddress()).toLowerCase() ||
    combatToken.toLowerCase() !== season.token.toLowerCase() || combatProgression.toLowerCase() !== (await progression.getAddress()).toLowerCase() ||
    BigInt(combatSeason) !== seasonId
  ) throw new Error("La verificación posterior al despliegue no coincide. No se genera el lote Safe.");

  const managerInterface = new ethers.Interface(MANAGER_ABI);
  const vaultInterface = new ethers.Interface(VAULT_ABI);
  const controllerInterface = new ethers.Interface(CONTROLLER_ABI);
  const rankingAddress = await ranking.getAddress();
  const productionAddress = await production.getAddress();
  const progressionAddress = await progression.getAddress();
  const eventEngineAddress = await eventEngine.getAddress();
  const transactions = [];
  if (registeredAvatarNFT === ethers.ZeroAddress) {
    transactions.push(createSafeTransaction(managerAddress, managerInterface, "setSeasonAvatarNFT", [seasonId.toString(), avatarAddress]));
  }
  transactions.push(
    createSafeTransaction(managerAddress, managerInterface, "setSeasonRankingEngine", [seasonId.toString(), rankingAddress]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonEventEngine", [seasonId.toString(), eventEngineAddress]),
    createSafeTransaction(vaultAddress, vaultInterface, "setRankingEngine", [seasonId.toString(), rankingAddress]),
    createSafeTransaction(vaultAddress, vaultInterface, "setPrizeSchedule", [seasonId.toString(), APPROVED_PRIZE_SCHEDULE_BPS]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonModule", [seasonId.toString(), productionAddress, true, false]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonModule", [seasonId.toString(), progressionAddress, false, true]),
    createSafeTransaction(controllerAddress, controllerInterface, "setSeasonProgression", [seasonId.toString(), progressionAddress]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonModule", [seasonId.toString(), await combat.getAddress(), false, true]),
    createSafeTransaction(managerAddress, managerInterface, "setSeasonClosureModules", [seasonId.toString(), productionAddress, vaultAddress])
  );
  if (ownerIsSafe) {
    const batch = createSafeBatch({
      chainId: 4801, safeAddress: adminOwnerAddress, creatorAddress: operator.address,
      name: "WORLD COLONIES · Configurar temporada " + seasonId,
      description: "Configuración administrativa de ranking, eventos, premios, producción, progresión, CombatEngine y cierre. Incluye el registro del NFT de avatares si todavía no está registrado. Requiere el umbral configurado de la Safe.",
      transactions
    });
    writeBatch(batch, batchOutput);
  } else {
    if (registeredAvatarNFT === ethers.ZeroAddress) await (await manager.setSeasonAvatarNFT(seasonId, avatarAddress)).wait();
    await (await manager.setSeasonRankingEngine(seasonId, rankingAddress)).wait();
    await (await manager.setSeasonEventEngine(seasonId, eventEngineAddress)).wait();
    await (await vault.setRankingEngine(seasonId, rankingAddress)).wait();
    await (await vault.setPrizeSchedule(seasonId, APPROVED_PRIZE_SCHEDULE_BPS)).wait();
    await (await manager.setSeasonModule(seasonId, productionAddress, true, false)).wait();
    await (await manager.setSeasonModule(seasonId, progressionAddress, false, true)).wait();
    await (await controller.setSeasonProgression(seasonId, progressionAddress)).wait();
    await (await manager.setSeasonModule(seasonId, await combat.getAddress(), false, true)).wait();
    await (await manager.setSeasonClosureModules(seasonId, productionAddress, vaultAddress)).wait();
    const combatAuthorized = await token.combatControllers(await combat.getAddress());
    if (!combatAuthorized) throw new Error("CombatEngine no quedó autorizado como controlador de combate de la temporada.");
    console.log("Configuración de temporada ejecutada directamente por la billetera propietaria.");
  }
  console.log(JSON.stringify({
    chainId: 4801, seasonId: seasonId.toString(), seasonToken: season.token,
    seasonStart: Number(season.startTime), seasonEnd: Number(season.endTime),
    adminOwner: adminOwnerAddress, adminMode: ownerIsSafe ? "Safe" : "single-owner",
    deployedBy: operator.address,
    contracts: { rankingEngine: rankingAddress, productionEngine: productionAddress, landProgression: progressionAddress, seasonEventEngine: eventEngineAddress, combatEngine: await combat.getAddress() },
    productionTokensPerLandPerHour: process.env.TOKENS_PER_LAND_PER_HOUR || "10",
    prizeScheduleBps: APPROVED_PRIZE_SCHEDULE_BPS,
    safeBatchTransactions: ownerIsSafe ? transactions.length : 0,
    broadcastAdministrativeTransactions: !ownerIsSafe
  }, null, 2));
  if (ownerIsSafe) console.log("Los módulos de temporada están desplegados, pero requieren ejecutar el lote Safe para conectarlos a la temporada. Importá el JSON en Safe Transaction Builder y ejecutalo con el umbral configurado.");
  else console.log("Los módulos quedaron desplegados y configurados por el propietario individual.");
}

main().catch(error => {
  console.error("No se pudieron preparar los módulos de la temporada:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
