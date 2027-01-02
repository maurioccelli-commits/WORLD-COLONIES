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
  "function productionEngine() view returns(address)",
  "function productionFinalized() view returns(bool)"
];
const LIQUIDITY_ABI = [
  "function poolSeeded() view returns(bool)",
  "function pendingBatchWld() view returns(uint256)",
  "function liquidityWldAccrued() view returns(uint256)",
  "function seedAutomationKeeper() view returns(address)",
  "function wld() view returns(address)",
  "function seasonToken() view returns(address)",
  "function seedPool(uint256 deadline) returns(uint256)",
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
const PRIZE_VAULT_ABI = [
  "function seasonManager() view returns(address)",
  "function seasonFinalized(uint256) view returns(bool)",
  "function finalizedAt(uint256) view returns(uint64)",
  "function expiredPrizesSwept(uint256) view returns(bool)",
  "function sweepExpiredPrizes(uint256)"
];
const ZERO = ethers.ZeroAddress.toLowerCase();

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error("Falta configurar " + name + ".");
  return value.trim();
}

async function retryPendingLiquidity({ liquidityAddress, provider, operator, maxTxGas }) {
  if (!liquidityAddress || liquidityAddress.toLowerCase() === ZERO) return "not-configured";
  const liquidity = new ethers.Contract(liquidityAddress, LIQUIDITY_ABI, operator);
  if (!(await liquidity.poolSeeded())) return "not-seeded";
  const pending = await liquidity.pendingBatchWld();
  if (pending === 0n) return "nothing-pending";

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

async function ensureInitialPoolSeeded({ liquidityAddress, provider, operator, maxTxGas }) {
  const liquidity = new ethers.Contract(liquidityAddress, LIQUIDITY_ABI, operator);
  if (await liquidity.poolSeeded()) return "already-seeded";
  const keeper = await liquidity.seedAutomationKeeper();
  if (keeper.toLowerCase() !== operator.address.toLowerCase()) return "awaiting-owner-keeper-authorization";

  const [wldAddress, tokenAddress, pending, accrued] = await Promise.all([
    liquidity.wld(), liquidity.seasonToken(), liquidity.pendingBatchWld(), liquidity.liquidityWldAccrued()
  ]);
  const wld = new ethers.Contract(wldAddress, ["function balanceOf(address) view returns(uint256)"], provider);
  const token = new ethers.Contract(tokenAddress, [
    "function balanceOf(address) view returns(uint256)",
    "function availableLiquidityReserve() view returns(uint256)",
    "function liquidityManager() view returns(address)",
    "function liquidityTreasury() view returns(address)",
    "function liquidityReleased() view returns(uint256)",
    "function liquidityMintCap() view returns(uint256)",
    "function liquidityMinted() view returns(uint256)",
    "function liquidityTreasuryConfigured() view returns(bool)"
  ], provider);
  const [wldBalance, tokenBalance, tokenReserve, configured, configuredManager, treasuryAddress, released, mintCap, minted] = await Promise.all([
    wld.balanceOf(liquidityAddress), token.balanceOf(liquidityAddress), token.availableLiquidityReserve(),
    token.liquidityTreasuryConfigured(), token.liquidityManager(), token.liquidityTreasury(),
    token.liquidityReleased(), token.liquidityMintCap(), token.liquidityMinted()
  ]);
  const treasuryBalance = await token.balanceOf(treasuryAddress);
  const requiredSeasonAllocation = ethers.parseEther("20000000");
  if (!configured || configuredManager.toLowerCase() !== liquidityAddress.toLowerCase() ||
      mintCap !== requiredSeasonAllocation || minted !== requiredSeasonAllocation ||
      released !== 0n || treasuryBalance !== requiredSeasonAllocation) {
    return "awaiting-complete-20m-season-token-allocation";
  }
  if (wldBalance < ethers.parseEther("1") + pending + accrued ||
      tokenBalance + tokenReserve < ethers.parseEther("20000")) {
    return "awaiting-initial-seed-funds";
  }

  const latest = await provider.getBlock("latest");
  const deadline = BigInt(latest.timestamp) + 300n;
  const selected = await selectMaxSafeBatch({
    provider,
    maxBatch: 1,
    maxTxGas,
    estimate: () => liquidity.seedPool.estimateGas(deadline)
  });
  const tx = await liquidity.seedPool(deadline, { gasLimit: selected.gasLimit });
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1 || !(await liquidity.poolSeeded())) {
    throw new Error("La siembra inicial de 1 WLD + 20.000 tokens no quedó confirmada on-chain.");
  }
  return "seeded";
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

  const presaleDuration = BigInt(await manager.landPresaleDuration(seasonId));
  const seasonStart = BigInt(season.startTime);
  if (seasonStart < presaleDuration) return "invalid-presale-window";
  if (now < seasonStart - presaleDuration) return "waiting-for-presale-window";

  const liquidityAddress = await manager.seasonLiquidityManager(seasonId);
  if (liquidityAddress.toLowerCase() === ZERO) return "liquidity-manager-not-configured";
  const seedStatus = await ensureInitialPoolSeeded({
    liquidityAddress, provider, operator: manager.runner, maxTxGas: BigInt(required("WORLDCHAIN_MAX_TX_GAS"))
  });
  if (seedStatus !== "seeded" && seedStatus !== "already-seeded") return "initial-pool-" + seedStatus;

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
  const tokenProductionAddress = await token.productionEngine();
  if (tokenProductionAddress.toLowerCase() !== productionAddress.toLowerCase()) {
    throw new Error("El motor de producción no está correctamente vinculado.");
  }

  const production = new ethers.Contract(productionAddress, PRODUCTION_ABI, operator);
  const vault = new ethers.Contract(vaultAddress, PRIZE_VAULT_ABI, operator);
  const [productionSeason, productionManager, vaultManager] = await Promise.all([
    production.seasonId(), production.seasonManager(), vault.seasonManager()
  ]);
  if (
    BigInt(productionSeason) !== BigInt(seasonId) ||
    productionManager.toLowerCase() !== manager.target.toLowerCase() ||
    vaultManager.toLowerCase() !== manager.target.toLowerCase()
  ) throw new Error("Los módulos de cierre no pertenecen a la temporada indicada.");

  // MerklePrizeVault stores the allocation in the published root; it has no legacy fixed prize schedule.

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
    provider,
    operator,
    maxTxGas
  });

  // Claim activation is a manual administrator action after the three admin checks.
  // The lifecycle worker may continue with expiry sweeping only after the admin launches claims.
  if (!(await vault.seasonFinalized(seasonId))) return "awaiting-admin-claim-launch";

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
  const privateKey = required("OPERATOR_PRIVATE_KEY");
  const managerAddress = required("SEASON_MANAGER_ADDRESS");
  if (!ethers.isAddress(managerAddress) || (await ethers.provider.getCode(managerAddress)) === "0x") {
    throw new Error("SEASON_MANAGER_ADDRESS no corresponde a un contrato desplegado.");
  }
  const maxTxGas = BigInt(required("WORLDCHAIN_MAX_TX_GAS"));
  if (maxTxGas <= 0n) throw new Error("WORLDCHAIN_MAX_TX_GAS debe ser positivo.");

  const operator = new ethers.Wallet(privateKey, ethers.provider);
  const expectedOperator = required("OPERATOR_ADDRESS");
  if (!ethers.isAddress(expectedOperator) || operator.address.toLowerCase() !== expectedOperator.toLowerCase()) {
    throw new Error("La billetera de automatización no coincide con la cuenta Operator configurada.");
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
  console.log(JSON.stringify({ network: "World Chain Mainnet", operator: operator.address, results }, null, 2));
}

if (require.main === module) {
  main().catch((error) => {
    console.error("No se pudo completar la automatización de temporadas:", error.shortMessage || error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { ensureInitialPoolSeeded, openScheduledSales, retryPendingLiquidity, finalizeSeason, main };
