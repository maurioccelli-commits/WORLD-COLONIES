"use strict";

const { ethers } = require("hardhat");
const { selectMaxSafeBatch, waitForAdaptiveDispatch } = require("./auto-gas-batch");

const MANAGER_ABI = [
  "function seasonCount() view returns(uint256)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function seasonPricesConfigured(uint256) view returns(bool)",
  "function landPresaleDurationConfigured(uint256) view returns(bool)",
  "function landPresaleDuration(uint256) view returns(uint64)",
  "function activeLandSalesSeason() view returns(uint256)",
  "function moduleStateConfigured(uint256,uint8) view returns(bool)",
  "function getModuleState(uint256,uint8) view returns(uint8)",
  "function emergencyPaused() view returns(bool)",
  "function seasonLiquidityManager(uint256) view returns(address)",
  "function productionEngineForSeason(uint256) view returns(address)",
  "function prizeVaultForSeason(uint256) view returns(address)",
  "function openLandSales(uint256)",
  "function isModuleOperational(uint256,uint8) view returns(bool)"
];
const TOKEN_ABI = [
  "function rankingEngine() view returns(address)",
  "function productionEngine() view returns(address)",
  "function productionFinalized() view returns(bool)"
];
const LIQUIDITY_ABI = [
  "function poolSeeded() view returns(bool)",
  "function pendingBatchWld() view returns(uint256)",
  "function processPendingLiquidity(uint256 deadline) returns(uint256 wldSpent,uint256 seasonTokenSpent)"
];
const PRODUCTION_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function productionFinalized() view returns(bool)",
  "function finalizationCursor() view returns(uint256)",
  "function finalizationSnapshotTaken() view returns(bool)",
  "function MAX_LAND_IDS_PER_FINALIZATION() view returns(uint256)",
  "function finalizeSeason(uint256)"
];
const RANKING_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function seasonEnd() view returns(uint64)",
  "function finalized() view returns(bool)",
  "function winnerCount() view returns(uint256)",
  "function MAX_FINALIZE_BATCH() view returns(uint256)",
  "function continueFinalization(uint256)"
];
const PRIZE_VAULT_ABI = [
  "function seasonManager() view returns(address)",
  "function rankingEngineOf(uint256) view returns(address)",
  "function scheduleConfigured(uint256) view returns(bool)",
  "function prizeScheduleLength(uint256) view returns(uint256)",
  "function seasonFinalized(uint256) view returns(bool)",
  "function finalizedAt(uint256) view returns(uint64)",
  "function expiredPrizesSwept(uint256) view returns(bool)",
  "function finalizeSeason(uint256)",
  "function sweepExpiredPrizes(uint256)"
];
const ZERO = ethers.ZeroAddress.toLowerCase();

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error("Falta configurar " + name + ".");
  return value.trim();
}

async function retryPendingLiquidity({ liquidityAddress, seasonTokenAddress, provider, operator, maxTxGas }) {
  if (!liquidityAddress || liquidityAddress.toLowerCase() === ZERO) return "not-configured";
  const liquidity = new ethers.Contract(liquidityAddress, LIQUIDITY_ABI, operator);
  if (!(await liquidity.poolSeeded())) return "not-seeded";
  const pending = await liquidity.pendingBatchWld();
  if (pending === 0n) return "nothing-pending";
  const token = new ethers.Contract(seasonTokenAddress, [
    "function balanceOf(address) view returns(uint256)"
  ], provider);
  if ((await token.balanceOf(liquidityAddress)) === 0n) return "waiting-for-season-tokens";

  const latest = await provider.getBlock("latest");
  const deadline = BigInt(latest.timestamp) + 300n;
  const selected = await selectMaxSafeBatch({
    provider,
    maxBatch: 1,
    maxTxGas,
    estimate: () => liquidity.processPendingLiquidity.estimateGas(deadline)
  });
  try {
    const tx = await liquidity.processPendingLiquidity(deadline, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("La contribución de liquidez no se confirmó.");
    return "processed";
  } catch (error) {
    console.warn("La contribución de liquidez quedó pendiente para el próximo intento:", error.shortMessage || error.message || error);
    return "retry-deferred";
  }
}

async function openScheduledSales({ manager, provider, seasonId, season }) {
  const now = BigInt((await provider.getBlock("latest")).timestamp);
  if (now >= BigInt(season.endTime)) return "season-ended";
  if (!(await manager.seasonPricesConfigured(seasonId)) ||
      !(await manager.landPresaleDurationConfigured(seasonId))) return "configuration-incomplete";

  if (BigInt(seasonId) > 1n) {
    const previousId = BigInt(seasonId) - 1n;
    const previousProductionAddress = await manager.productionEngineForSeason(previousId);
    const previousVaultAddress = await manager.prizeVaultForSeason(previousId);
    if (previousProductionAddress.toLowerCase() === ZERO || previousVaultAddress.toLowerCase() === ZERO) {
      return "previous-season-not-finalized";
    }
    const previousProduction = new ethers.Contract(previousProductionAddress, [
      "function productionFinalized() view returns(bool)"
    ], provider);
    const previousVault = new ethers.Contract(previousVaultAddress, [
      "function seasonFinalized(uint256) view returns(bool)"
    ], provider);
    if (!(await previousProduction.productionFinalized()) ||
        !(await previousVault.seasonFinalized(previousId))) {
      return "previous-season-not-finalized";
    }
  }

  if (await manager.emergencyPaused()) return "emergency-paused";
  if (await manager.moduleStateConfigured(seasonId, 0)) {
    const configuredState = Number(await manager.getModuleState(seasonId, 0));
    if (configuredState !== 0) return "sales-disabled-by-administrator";
  }

  const activeSeason = await manager.activeLandSalesSeason();
  if (BigInt(activeSeason) === BigInt(seasonId)) return "already-open";
  if (BigInt(activeSeason) !== 0n) {
    const active = await manager.seasons(activeSeason);
    if (now < BigInt(active.endTime)) return "another-season-sales-active";
  }

  const liquidityAddress = await manager.seasonLiquidityManager(seasonId);
  if (liquidityAddress.toLowerCase() === ZERO) return "liquidity-manager-not-configured";
  const liquidity = new ethers.Contract(liquidityAddress, LIQUIDITY_ABI, manager.runner);
  if (!(await liquidity.poolSeeded())) return "initial-liquidity-not-seeded";

  const tx = await manager.openLandSales(seasonId);
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error("La apertura de ventas no se confirmó.");
  return "opened";
}

async function finalizeSeason({ manager, provider, seasonId, season, operator, maxTxGas }) {
  const productionAddress = await manager.productionEngineForSeason(seasonId);
  const vaultAddress = await manager.prizeVaultForSeason(seasonId);
  if (productionAddress.toLowerCase() === ZERO || vaultAddress.toLowerCase() === ZERO) {
    return "closure-modules-not-configured";
  }

  const token = new ethers.Contract(season.token, TOKEN_ABI, provider);
  const [rankingAddress, tokenProductionAddress] = await Promise.all([
    token.rankingEngine(), token.productionEngine()
  ]);
  if (rankingAddress.toLowerCase() === ZERO ||
      tokenProductionAddress.toLowerCase() !== productionAddress.toLowerCase()) {
    throw new Error("Los motores de producción y ranking no están correctamente vinculados.");
  }

  const production = new ethers.Contract(productionAddress, PRODUCTION_ABI, operator);
  const ranking = new ethers.Contract(rankingAddress, RANKING_ABI, operator);
  const vault = new ethers.Contract(vaultAddress, PRIZE_VAULT_ABI, operator);
  const [productionSeason, productionManager, rankingSeason, rankingManager, rankingEnd, vaultManager] =
    await Promise.all([
      production.seasonId(), production.seasonManager(), ranking.seasonId(),
      ranking.seasonManager(), ranking.seasonEnd(), vault.seasonManager()
    ]);
  if (
    BigInt(productionSeason) !== BigInt(seasonId) ||
    productionManager.toLowerCase() !== manager.target.toLowerCase() ||
    BigInt(rankingSeason) !== BigInt(seasonId) ||
    rankingManager.toLowerCase() !== manager.target.toLowerCase() ||
    BigInt(rankingEnd) !== BigInt(season.endTime) ||
    vaultManager.toLowerCase() !== manager.target.toLowerCase() ||
    vaultRanking.toLowerCase() !== rankingAddress.toLowerCase()
  ) throw new Error("Los módulos de cierre no pertenecen a la temporada indicada.");

  // Merkle vaults deliberately use a separate review-and-claim process.
  let scheduleConfigured;
  try {
    scheduleConfigured = await vault.scheduleConfigured(seasonId);
  } catch {
    return "merkle-prize-review-required";
  }
  const vaultRanking = await vault.rankingEngineOf(seasonId);
  if (vaultRanking.toLowerCase() !== rankingAddress.toLowerCase()) {
    throw new Error("PrizeVault no está vinculado al ranking de esta temporada.");
  }
  if (!scheduleConfigured || BigInt(await vault.prizeScheduleLength(seasonId)) !== 100n) {
    throw new Error("La tabla de premios no está configurada correctamente.");
  }

  while (!(await production.productionFinalized())) {
    if (!(await manager.isModuleOperational(seasonId, 2))) return "production-paused";
    await waitForAdaptiveDispatch(provider);
    const selected = await selectMaxSafeBatch({
      provider,
      maxBatch: Number(await production.MAX_LAND_IDS_PER_FINALIZATION()),
      maxTxGas,
      estimate: (size) => production.finalizeSeason.estimateGas(size)
    });
    const tx = await production.finalizeSeason(selected.batchSize, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Falló un lote de cierre de producción.");
  }

  if (!(await token.productionFinalized())) {
    throw new Error("El cierre de producción no quedó reflejado en el token.");
  }

  await retryPendingLiquidity({
    liquidityAddress: await manager.seasonLiquidityManager(seasonId),
    seasonTokenAddress: season.token,
    provider,
    operator,
    maxTxGas
  });

  while (!(await ranking.finalized())) {
    if (!(await manager.isModuleOperational(seasonId, 5))) return "ranking-paused";
    await waitForAdaptiveDispatch(provider);
    const selected = await selectMaxSafeBatch({
      provider,
      maxBatch: Number(await ranking.MAX_FINALIZE_BATCH()),
      maxTxGas,
      estimate: (size) => ranking.continueFinalization.estimateGas(size)
    });
    const tx = await ranking.continueFinalization(selected.batchSize, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Falló un lote de cierre del ranking.");
  }

  while (!(await vault.seasonFinalized(seasonId))) {
    if (!(await manager.isModuleOperational(seasonId, 6))) return "prize-processing-paused";
    const selected = await selectMaxSafeBatch({
      provider,
      maxBatch: 1,
      maxTxGas,
      estimate: () => vault.finalizeSeason.estimateGas(seasonId)
    });
    const tx = await vault.finalizeSeason(seasonId, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Falló la asignación final de premios.");
  }

  const finalizedAt = BigInt(await vault.finalizedAt(seasonId));
  const latest = await provider.getBlock("latest");
  if (
    !await vault.expiredPrizesSwept(seasonId) &&
    BigInt(latest.timestamp) > finalizedAt + 30n * 24n * 60n * 60n
  ) {
    const tx = await vault.sweepExpiredPrizes(seasonId);
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Falló el cierre de premios no reclamados.");
  }
  return "season-finalized";
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 480) {
    throw new Error("La automatización de temporadas está limitada a World Chain Mainnet (480).");
  }
  const privateKey = required("SEASON_LP_FEE_KEEPER_PRIVATE_KEY");
  const managerAddress = required("SEASON_MANAGER_ADDRESS");
  if (!ethers.isAddress(managerAddress) || (await ethers.provider.getCode(managerAddress)) === "0x") {
    throw new Error("SEASON_MANAGER_ADDRESS no corresponde a un contrato desplegado.");
  }
  const maxTxGas = BigInt(required("WORLDCHAIN_MAX_TX_GAS"));
  if (maxTxGas <= 0n) throw new Error("WORLDCHAIN_MAX_TX_GAS debe ser positivo.");

  const operator = new ethers.Wallet(privateKey, ethers.provider);
  const expectedKeeper = required("SEASON_LP_FEE_KEEPER_ADDRESS");
  if (!ethers.isAddress(expectedKeeper) || operator.address.toLowerCase() !== expectedKeeper.toLowerCase()) {
    throw new Error("La billetera de automatización no coincide con el Keeper dedicado aprobado.");
  }
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, operator);
  const seasonCount = Number(await manager.seasonCount());
  const results = [];

  for (let id = 1; id <= seasonCount; id++) {
    const season = await manager.seasons(id);
    if (season.token.toLowerCase() === ZERO) continue;
    const liquidityAddress = await manager.seasonLiquidityManager(id);
    const liquidity = await retryPendingLiquidity({
      liquidityAddress,
      seasonTokenAddress: season.token,
      provider: ethers.provider,
      operator,
      maxTxGas
    });
    const sales = await openScheduledSales({ manager, provider: ethers.provider, seasonId: id, season });
    let closure = "not-ended";
    const latest = await ethers.provider.getBlock("latest");
    if (BigInt(latest.timestamp) >= BigInt(season.endTime)) {
      closure = await finalizeSeason({
        manager, provider: ethers.provider, seasonId: id, season, operator, maxTxGas
      });
    }
    results.push({ seasonId: id, liquidity, sales, closure });
  }
  console.log(JSON.stringify({ network: "World Chain Mainnet", keeper: operator.address, results }, null, 2));
}

if (require.main === module) {
  main().catch((error) => {
    console.error("No se pudo completar la automatización de temporadas:", error.shortMessage || error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { openScheduledSales, retryPendingLiquidity, finalizeSeason, main };
