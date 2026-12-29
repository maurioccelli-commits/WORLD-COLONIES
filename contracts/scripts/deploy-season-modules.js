"use strict";

const { ethers } = require("hardhat");
const { openDeploymentJournal } = require("./season-deployment-journal");
let deploymentJournal;

const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function presaleStartTimeOf(uint256) view returns(uint64)",
  "function seasonLandNFT(uint256) view returns(address)",
  "function seasonAvatarNFT(uint256) view returns(address)",
  "function eventEngineForSeason(uint256) view returns(address)",
  "function setSeasonAvatarNFT(uint256 seasonId,address avatarNFT)",
  "function setSeasonRankingEngine(uint256 seasonId,address rankingEngine)",
  "function setSeasonEventEngine(uint256 seasonId,address eventEngine)",
  "function setSeasonModule(uint256 seasonId,address module,bool canMint,bool canMoveEligible)",
  "function setSeasonClosureModules(uint256 seasonId,address productionEngine,address prizeVault)"
];
const VAULT_ABI = [
  "function owner() view returns(address)",
  "function wld() view returns(address)",
  "function ROOT_REVIEW_PERIOD() view returns(uint64)",
  "function setSaleAuthorization(address sale,bool authorized)"
];
const TOKEN_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function rankingEngine() view returns(address)",
  "function productionEngine() view returns(address)",
  "function productionFinalized() view returns(bool)",
  "function combatControllers(address) view returns(bool)"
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

function parseConsumableRevenueSplit() {
  const names = ["CONSUMABLE_PRIZE_BPS", "CONSUMABLE_DEVELOPMENT_BPS", "CONSUMABLE_CREATOR_BPS", "CONSUMABLE_LIQUIDITY_BPS"];
  const defaults = [null, null, null, null];
  const values = names.map((name, index) => {
    const raw = process.env[name];
    const value = raw === undefined ? defaults[index] : Number(raw);
    if (value === null || !Number.isInteger(value) || value < 0) throw new Error(name + " must be explicitly configured; the approved consumables split must be passed explicitly at deployment.");
    return value;
  });
  const approved = [7500, 1000, 1000, 500];
  if (values.some((value, index) => value !== approved[index])) {
    throw new Error("Consumables revenue split must exactly match the approved 75/10/10/5 distribution (75/15/10 total, with liquidity included in operations).");
  }
  return values;
}

async function requireCode(provider, address, label) {
  if (!ethers.isAddress(address) || (await provider.getCode(address)) === "0x") {
    throw new Error(label + " debe ser una dirección válida con contrato desplegado.");
  }
}
async function deploy(name, args) {
  if (!deploymentJournal) throw new Error("El journal de despliegue no está inicializado.");
  return deploymentJournal.deploy(name, args);
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 4801) throw new Error("El despliegue de temporadas está limitado a World Chain Sepolia (4801). Mainnet bloqueada.");
  const [operator] = await ethers.getSigners();
  if (!operator) throw new Error("Falta DEPLOYER_PRIVATE_KEY para desplegar los contratos.");

  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || operator.address;
  if (!ethers.isAddress(adminOwnerAddress) || adminOwnerAddress.toLowerCase() !== operator.address.toLowerCase()) throw new Error("Las primeras temporadas requieren que el operador sea la misma billetera EOA propietaria.");
  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  const vaultAddress = process.env.MERKLE_PRIZE_VAULT_ADDRESS;
  const registryAddress = process.env.PLAYER_REGISTRY_ADDRESS;
  const wldAddress = process.env.WLD_TOKEN_ADDRESS;
  const developmentTreasury = process.env.DEVELOPMENT_TREASURY_ADDRESS;
  const creatorTreasury = process.env.CREATOR_TREASURY_ADDRESS;
  const seasonId = BigInt(process.env.SEASON_ID || "0");
  const consumableRevenueSplit = parseConsumableRevenueSplit();
  const attackBoostPriceWld = process.env.ATTACK_BOOST_PRICE_WLD;
  if (!process.env.SHIELD_PRICE_WLD || !attackBoostPriceWld) throw new Error("SHIELD_PRICE_WLD y ATTACK_BOOST_PRICE_WLD deben ser elegidos explícitamente por el administrador para esta temporada.");
  const avatarPriceWld = process.env.COMBAT_AVATAR_PRICE_WLD;
  if (!process.env.LAND_PRICE_WLD || !avatarPriceWld) throw new Error("LAND_PRICE_WLD y COMBAT_AVATAR_PRICE_WLD deben ser elegidos explícitamente por el administrador.");
  for (const [name, address] of [
    ["ADMIN_OWNER_ADDRESS", adminOwnerAddress], ["SEASON_MANAGER_ADDRESS", managerAddress],
    ["MERKLE_PRIZE_VAULT_ADDRESS", vaultAddress], ["PLAYER_REGISTRY_ADDRESS", registryAddress],
    ["WLD_TOKEN_ADDRESS", wldAddress], ["DEVELOPMENT_TREASURY_ADDRESS", developmentTreasury],
    ["CREATOR_TREASURY_ADDRESS", creatorTreasury]
  ]) {
    if (!address || !ethers.isAddress(address) || address === ethers.ZeroAddress) throw new Error(name + " debe ser una dirección EVM válida y no nula.");
  }
  for (const [name, address] of [["SEASON_MANAGER_ADDRESS", managerAddress], ["MERKLE_PRIZE_VAULT_ADDRESS", vaultAddress], ["PLAYER_REGISTRY_ADDRESS", registryAddress], ["WLD_TOKEN_ADDRESS", wldAddress]]) {
    await requireCode(ethers.provider, address, name);
  }
  if ((await ethers.provider.getCode(adminOwnerAddress)) !== "0x") throw new Error("ADMIN_OWNER_ADDRESS debe ser una billetera EOA, no un contrato.");
  if (seasonId <= 0n) throw new Error("SEASON_ID debe ser el identificador confirmado de la temporada recién creada.");

  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, operator);
  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, operator);
  const [managerOwner, vaultOwner, registryOwner, vaultWld, vaultReviewPeriod, season, registeredLandNFT, registeredAvatarNFT, existingEventEngine] = await Promise.all([
    manager.owner(), vault.owner(), new ethers.Contract(registryAddress, REGISTRY_ABI, ethers.provider).owner(),
    vault.wld(), vault.ROOT_REVIEW_PERIOD(), manager.seasons(seasonId), manager.seasonLandNFT(seasonId), manager.seasonAvatarNFT(seasonId),
    manager.eventEngineForSeason(seasonId)
  ]);
  for (const [label, owner] of [["SeasonManager", managerOwner], ["MerklePrizeVault", vaultOwner], ["PlayerRegistry", registryOwner]]) {
    if (owner.toLowerCase() !== adminOwnerAddress.toLowerCase()) throw new Error(label + " no pertenece a ADMIN_OWNER_ADDRESS.");
  }
  if (vaultWld.toLowerCase() !== wldAddress.toLowerCase()) throw new Error("WLD_TOKEN_ADDRESS no coincide con MerklePrizeVault.wld().");
  if (BigInt(vaultReviewPeriod) !== 86400n) throw new Error("MERKLE_PRIZE_VAULT_ADDRESS debe implementar MerklePrizeVault y su revisión pública de 24 horas.");
  if (season.token === ethers.ZeroAddress) throw new Error("SEASON_ID no existe en SeasonManager.");
  if (registeredLandNFT !== ethers.ZeroAddress || registeredAvatarNFT !== ethers.ZeroAddress || existingEventEngine !== ethers.ZeroAddress) {
    throw new Error("La temporada ya tiene colecciones NFT o motor de eventos registrados. No se reutilizan ni reemplazan contratos.");
  }
  const latest = await ethers.provider.getBlock("latest");
  const presaleStartTime = await manager.presaleStartTimeOf(seasonId);
  const minimumRemaining = BigInt(process.env.MIN_SEASON_SETUP_REMAINING_SECONDS || "3600");
  if (minimumRemaining < 900n) throw new Error("MIN_SEASON_SETUP_REMAINING_SECONDS no puede ser inferior a 15 minutos.");
  if (!latest || BigInt(presaleStartTime) <= BigInt(latest.timestamp) + minimumRemaining) {
    throw new Error("La preventa ya comenzó o no queda margen suficiente para desplegar y configurar. Se requiere al menos " + minimumRemaining + " segundos antes de su apertura.");
  }
  const token = new ethers.Contract(season.token, TOKEN_ABI, ethers.provider);
  const [tokenSeasonId, tokenManager, currentRanking, currentProduction, productionFinalized] = await Promise.all([
    token.seasonId(), token.seasonManager(), token.rankingEngine(), token.productionEngine(),
    token.productionFinalized()
  ]);
  if (BigInt(tokenSeasonId) !== seasonId || tokenManager.toLowerCase() !== managerAddress.toLowerCase()) throw new Error("El token de temporada no coincide con el manager o seasonId indicado.");
  if (currentRanking !== ethers.ZeroAddress || currentProduction !== ethers.ZeroAddress || productionFinalized) {
    throw new Error("La temporada ya tiene configuración de ranking/producción/premios o fue finalizada. Se detiene para evitar duplicados.");
  }

  const landPrice = ethers.parseUnits(process.env.LAND_PRICE_WLD, 18);
  const productionRate = ethers.parseUnits("1", 18);
  if (landPrice <= 0n || productionRate <= 0n) throw new Error("LAND_PRICE_WLD y TOKENS_PER_LAND_PER_HOUR deben ser mayores que cero.");

  const journalSigner = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, ethers.provider);
  if (journalSigner.address.toLowerCase() !== operator.address.toLowerCase()) {
    throw new Error("La clave del journal no coincide con la cuenta operadora configurada en Hardhat.");
  }
  deploymentJournal = await openDeploymentJournal({
    ethers, provider: ethers.provider, signer: journalSigner, chainId: network.chainId,
    seasonId, manager: managerAddress, adminOwner: adminOwnerAddress
  });

  console.log("Preflight correcto. Se desplegarán colecciones NFT, ventas y módulos exclusivos de la temporada.", {
    chainId: 4801, seasonId: seasonId.toString(), adminOwner: adminOwnerAddress,
    adminMode: "EOA", operator: operator.address
  });

  // Every season receives fresh NFT contracts. Local IDs restart at 1 inside each collection.
  const land = await deploy("SeasonalLandNFT", [operator.address]);
  if (!(await land.seasonIdentityConfigured())) await (await land.configureSeasonIdentity(seasonId)).wait();
  if (BigInt(await land.seasonId()) !== seasonId) throw new Error("SeasonalLandNFT recuperado pertenece a otra temporada.");
  const currentLandRegistry = await land.playerRegistry();
  if (currentLandRegistry === ethers.ZeroAddress) await (await land.setPlayerRegistry(registryAddress)).wait();
  else if (currentLandRegistry.toLowerCase() !== registryAddress.toLowerCase()) throw new Error("SeasonalLandNFT tiene otro PlayerRegistry.");

  const avatarNFT = await deploy("CombatAvatarNFT", [operator.address]);
  if (!(await avatarNFT.seasonIdentityConfigured())) await (await avatarNFT.configureSeasonIdentity(seasonId)).wait();
  if (BigInt(await avatarNFT.seasonId()) !== seasonId) throw new Error("CombatAvatarNFT recuperado pertenece a otra temporada.");
  const currentAvatarRegistry = await avatarNFT.playerRegistry();
  if (currentAvatarRegistry === ethers.ZeroAddress) await (await avatarNFT.setPlayerRegistry(registryAddress)).wait();
  else if (currentAvatarRegistry.toLowerCase() !== registryAddress.toLowerCase()) throw new Error("CombatAvatarNFT tiene otro PlayerRegistry.");

  const landSale = await deploy("SeasonalLandSale", [
    adminOwnerAddress, wldAddress, await land.getAddress(), managerAddress, vaultAddress,
    developmentTreasury, creatorTreasury, landPrice
  ]);
  const currentLandSale = await land.sale();
  if (currentLandSale === ethers.ZeroAddress) await (await land.setSale(await landSale.getAddress())).wait();
  else if (currentLandSale.toLowerCase() !== (await landSale.getAddress()).toLowerCase()) throw new Error("SeasonalLandNFT apunta a otra venta.");
  const avatarSale = await deploy("CombatAvatarSale", [
    adminOwnerAddress, wldAddress, await avatarNFT.getAddress(), managerAddress, vaultAddress,
    developmentTreasury, creatorTreasury, ethers.parseEther(avatarPriceWld)
  ]);
  const currentAvatarSale = await avatarNFT.sale();
  if (currentAvatarSale === ethers.ZeroAddress) await (await avatarNFT.setSale(await avatarSale.getAddress())).wait();
  else if (currentAvatarSale.toLowerCase() !== (await avatarSale.getAddress()).toLowerCase()) throw new Error("CombatAvatarNFT apunta a otra venta.");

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
    ethers.parseEther(process.env.SHIELD_PRICE_WLD),
    ethers.parseEther(attackBoostPriceWld),
    ...consumableRevenueSplit
  ]);
  const controller = await deploy("AdminAssetController", [
    adminOwnerAddress, registryAddress, await land.getAddress(), await avatarNFT.getAddress(),
    seasonId, await progression.getAddress()
  ]);

  // NFT owners become the season administrator after the operator completes one-time wiring.
  for (const [label, nft] of [["parcelas", land], ["avatares", avatarNFT]]) {
    const currentOwner = await nft.owner();
    if (currentOwner.toLowerCase() === operator.address.toLowerCase() && currentOwner.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
      await (await nft.transferOwnership(adminOwnerAddress)).wait();
    } else if (currentOwner.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
      throw new Error("La colección de " + label + " tiene un propietario inesperado; se detiene la recuperación.");
    }
  }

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
  ) throw new Error("La verificación posterior al despliegue no coincide. No se prepara la vinculación administrativa.");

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

  const liquidityTreasuryAddress = process.env.LIQUIDITY_TREASURY_ADDRESS || "";
  if (liquidityTreasuryAddress && (!ethers.isAddress(liquidityTreasuryAddress) || (await operator.provider.getCode(liquidityTreasuryAddress)) === "0x")) {
    throw new Error("LIQUIDITY_TREASURY_ADDRESS debe ser un contrato válido.");
  }

  deploymentJournal.recordStep("admin-wiring", { status: "started" });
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
  if (liquidityTreasuryAddress) {
    await (await landSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    await (await avatarSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    await (await consumables.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
  }
  if (!(await token.combatControllers(combatAddress))) throw new Error("CombatEngine no quedó autorizado como controlador de combate de la temporada.");
  deploymentJournal.recordStep("admin-wiring", { status: "completed" });
  console.log("Configuración de temporada ejecutada directamente por la billetera EOA propietaria.");

  deploymentJournal.recordStep("admin-wiring", { status: ownerIsSafe ? "safe-batch-pending" : "started" });

  if (ownerIsSafe) {
    const batch = createSafeBatch({
      chainId: 4801, safeAddress: adminOwnerAddress, creatorAddress: operator.address,
      name: "WORLD COLONIES · Desplegar y configurar temporada " + seasonId,
      description: transactions.length + " operaciones administrativas: registrar avatar NFT, autorizar ventas y consumibles, enlazar controladores, vincular progresión con producción, configurar ranking/eventos/producción/combate, activar escudos y potenciadores, destino de liquidez opcional y cierre. Requiere dos de tres firmas.",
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
    if (liquidityTreasuryAddress) {
      await (await landSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
      await (await avatarSale.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
      await (await consumables.setLiquidityTreasury(liquidityTreasuryAddress)).wait();
    }
    if (!(await token.combatControllers(combatAddress))) throw new Error("CombatEngine no quedó autorizado como controlador de combate de la temporada.");
    console.log("Configuración de temporada ejecutada directamente por la billetera propietaria.");
    deploymentJournal.recordStep("admin-wiring", { status: "completed" });
  }

  console.log(JSON.stringify({
    chainId: 4801, seasonId: seasonId.toString(), seasonToken: season.token,
    presaleStart: Number(presaleStartTime), seasonStart: Number(season.startTime), seasonEnd: Number(season.endTime),
    adminOwner: adminOwnerAddress, adminMode: "EOA",
    deployedBy: operator.address,
    collections: {
      landNFT: landAddress, avatarNFT: avatarAddress,
      landCollection: "PLOT S" + seasonId, avatarCollection: "AVATAR S" + seasonId
    },
    sales: { landSale: landSaleAddress, avatarSale: avatarSaleAddress, landPriceWld: process.env.LAND_PRICE_WLD, avatarPriceWld },
    adminAssetController: controllerAddress,
    contracts: {
      rankingEngine: rankingAddress, productionEngine: productionAddress,
      landProgression: progressionAddress, seasonEventEngine: eventAddress, combatEngine: combatAddress,
      combatConsumables: consumablesAddress
    },
    productionTokensPerLandPerHour: "1",
    broadcastAdministrativeTransactions: true
  }, null, 2));
  console.log("Los contratos de la temporada quedaron desplegados y configurados por la billetera EOA. Las ventas permanecen cerradas hasta una apertura administrativa posterior.");
  const journalContracts = Object.fromEntries(Object.entries(deploymentJournal.snapshot().deployments).map(([name, item]) => [name, { address: item.address, status: item.status, transactionHash: item.transactionHash }]));
  deploymentJournal.recordStep("module-deployment", { status: "deployed-and-wired", contracts: journalContracts });
  console.log("Journal persistente:", deploymentJournal.file);
}

main().then(() => {
  if (deploymentJournal) deploymentJournal.close();
}).catch(error => {
  if (deploymentJournal) deploymentJournal.close();
  console.error("No se pudo desplegar/preparar la temporada:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
