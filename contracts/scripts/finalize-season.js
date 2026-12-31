"use strict";

const { ethers } = require("hardhat");
const { selectMaxSafeBatch, waitForAdaptiveDispatch } = require("./auto-gas-batch");

const MANAGER_ABI = [
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function isModuleOperational(uint256 seasonId,uint8 module) view returns(bool)"
];
const TOKEN_ABI = [
  "function rankingEngine() view returns(address)",
  "function productionEngine() view returns(address)",
  "function productionFinalized() view returns(bool)"
];
const PRODUCTION_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function landNFT() view returns(address)",
  "function productionFinalized() view returns(bool)",
  "function finalizationCursor() view returns(uint256)",
  "function finalizationMaxIndex() view returns(uint256)",
  "function finalizationSnapshotTaken() view returns(bool)",
  "function MAX_LAND_IDS_PER_FINALIZATION() view returns(uint256)",
  "function finalizeSeason(uint256 maxLandIds)"
];
const RANKING_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function seasonEnd() view returns(uint64)",
  "function finalized() view returns(bool)",
  "function finalizationStarted() view returns(bool)",
  "function winnerCount() view returns(uint256)",
  "function MAX_FINALIZE_BATCH() view returns(uint256)",
  "function continueFinalization(uint256 maxEntries)"
];
const PRIZE_VAULT_ABI = [
  "function seasonManager() view returns(address)",
  "function rankingEngineOf(uint256 seasonId) view returns(address)",
  "function scheduleConfigured(uint256 seasonId) view returns(bool)",
  "function prizeScheduleLength(uint256 seasonId) view returns(uint256)",
  "function seasonFinalized(uint256 seasonId) view returns(bool)",
  "function finalizeSeason(uint256 seasonId)"
];

async function main() {
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 4801) {
    throw new Error("Este ejecutor de cierre está limitado a World Chain Sepolia (4801). No permite Mainnet.");
  }
  if (process.env.CONFIRM_SEASON_FINALIZATION !== "YES") {
    throw new Error("Para enviar las transacciones, configurá CONFIRM_SEASON_FINALIZATION=YES después de revisar temporada y direcciones.");
  }

  const [operator] = await ethers.getSigners();
  if (!operator) throw new Error("Falta DEPLOYER_PRIVATE_KEY para pagar el gas de las tandas de cierre.");
  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  const seasonId = BigInt(process.env.SEASON_ID || "0");
  const productionAddress = process.env.PRODUCTION_ENGINE_ADDRESS;
  for (const [name, value] of [
    ["SEASON_MANAGER_ADDRESS", managerAddress],
    ["PRODUCTION_ENGINE_ADDRESS", productionAddress]
  ]) {
    if (!value || !ethers.isAddress(value) || (await ethers.provider.getCode(value)) === "0x") {
      throw new Error(name + " debe ser una dirección desplegada válida.");
    }
  }
  if (seasonId <= 0n) throw new Error("SEASON_ID debe ser positivo.");

  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, ethers.provider);
  const season = await manager.seasons(seasonId);
  if (season.token === ethers.ZeroAddress) throw new Error("La temporada indicada no existe.");
  const latest = await ethers.provider.getBlock("latest");
  if (!latest) throw new Error("No se pudo leer el último bloque.");
  if (BigInt(latest.timestamp) < BigInt(season.endTime)) {
    console.log("La temporada todavía está activa; el keeper volverá a comprobarla en su próxima ejecución.");
    return;
  }

  const token = new ethers.Contract(season.token, TOKEN_ABI, ethers.provider);
  const rankingAddress = await token.rankingEngine();
  const tokenProductionEngine = await token.productionEngine();
  if (rankingAddress === ethers.ZeroAddress) throw new Error("La temporada no tiene RankingEngine configurado.");
  if (tokenProductionEngine.toLowerCase() !== productionAddress.toLowerCase()) {
    throw new Error("PRODUCTION_ENGINE_ADDRESS no coincide con el motor autorizado por SeasonToken.");
  }

  const production = new ethers.Contract(productionAddress, PRODUCTION_ABI, operator);
  const ranking = new ethers.Contract(rankingAddress, RANKING_ABI, operator);
  const [productionSeason, productionManager, rankingSeason, rankingManager, rankingEnd] = await Promise.all([
    production.seasonId(), production.seasonManager(), ranking.seasonId(), ranking.seasonManager(), ranking.seasonEnd()
  ]);
  if (
    BigInt(productionSeason) !== seasonId ||
    productionManager.toLowerCase() !== managerAddress.toLowerCase() ||
    BigInt(rankingSeason) !== seasonId ||
    rankingManager.toLowerCase() !== managerAddress.toLowerCase() ||
    BigInt(rankingEnd) !== BigInt(season.endTime)
  ) throw new Error("Los módulos de producción/ranking no pertenecen a la temporada y SeasonManager indicados.");

  const prizeVaultAddress = process.env.PRIZE_VAULT_ADDRESS;
  if (!prizeVaultAddress || !ethers.isAddress(prizeVaultAddress) || (await ethers.provider.getCode(prizeVaultAddress)) === "0x") {
    throw new Error("PRIZE_VAULT_ADDRESS debe ser un contrato desplegado: el cierre incluye obligatoriamente la asignación de premios.");
  }
  const prizeVault = new ethers.Contract(prizeVaultAddress, PRIZE_VAULT_ABI, operator);
  const [vaultManager, vaultRanking, scheduleConfigured, scheduleLength] = await Promise.all([
    prizeVault.seasonManager(), prizeVault.rankingEngineOf(seasonId),
    prizeVault.scheduleConfigured(seasonId), prizeVault.prizeScheduleLength(seasonId)
  ]);
  if (
    vaultManager.toLowerCase() !== managerAddress.toLowerCase() ||
    vaultRanking.toLowerCase() !== rankingAddress.toLowerCase() ||
    !scheduleConfigured || BigInt(scheduleLength) !== 30n
  ) throw new Error("PrizeVault no está vinculado al manager/ranking de esta temporada o no tiene la tabla aprobada de 30 puestos.");

  const tokenProduction = await token.productionFinalized();
  if (tokenProduction !== await production.productionFinalized()) {
    throw new Error("El estado de cierre de ProductionEngine y SeasonToken no coincide. Se detiene para revisión.");
  }

  if (!(await production.productionFinalized()) && !(await manager.isModuleOperational(seasonId, 2))) {
    console.log("Cierre pausado: producción no está operativa. No se envió ninguna transacción.");
    return;
  }

  console.log("Cierre de temporada", {
    chainId: Number(network.chainId),
    seasonId: seasonId.toString(),
    seasonEnd: new Date(Number(season.endTime) * 1000).toISOString(),
    token: season.token,
    productionEngine: productionAddress,
    rankingEngine: rankingAddress,
    operator: operator.address
  });

  while (!(await production.productionFinalized())) {
    if (!(await manager.isModuleOperational(seasonId, 2))) {
      console.log("Producción pausada durante el cierre. El cursor queda preservado para la próxima ejecución.");
      return;
    }
    const dispatch = await waitForAdaptiveDispatch(ethers.provider);
    const selected = await selectMaxSafeBatch({
      provider: ethers.provider,
      maxBatch: Number(await production.MAX_LAND_IDS_PER_FINALIZATION()),
      maxTxGas: process.env.MAX_TX_GAS ? BigInt(process.env.MAX_TX_GAS) : undefined,
      estimate: (size) => production.finalizeSeason.estimateGas(size)
    });
    console.log("Ritmo adaptativo de producción", dispatch);
    console.log("Batch máximo seguro de producción", {
      batchSize: selected.batchSize,
      estimatedGas: selected.estimatedGas.toString(),
      gasLimit: selected.gasLimit.toString(),
      maxTxGas: selected.maxTxGas.toString(),
      blockGasLimit: selected.blockGasLimit.toString()
    });
    const tx = await production.finalizeSeason(selected.batchSize, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    console.log("Lote de producción confirmado", {
      transactionHash: receipt.hash,
      nextArrayIndex: (await production.finalizationCursor()).toString(),
      snapshotTaken: await production.finalizationSnapshotTaken(),
      snapshotMaxIndex: (await production.finalizationMaxIndex()).toString()
    });
  }

  if (!(await manager.isModuleOperational(seasonId, 5))) {
    console.log("Producción finalizada. Ranking pausado; se retomará cuando se reactive.");
    return;
  }
  while (!(await ranking.finalized())) {
    if (!(await manager.isModuleOperational(seasonId, 5))) {
      console.log("Ranking pausado. El cursor queda preservado para la próxima ejecución.");
      return;
    }
    const dispatch = await waitForAdaptiveDispatch(ethers.provider);
    const selected = await selectMaxSafeBatch({
      provider: ethers.provider,
      maxBatch: Number(await ranking.MAX_FINALIZE_BATCH()),
      maxTxGas: process.env.MAX_TX_GAS ? BigInt(process.env.MAX_TX_GAS) : undefined,
      estimate: (size) => ranking.continueFinalization.estimateGas(size)
    });
    console.log("Ritmo adaptativo de ranking", dispatch);
    console.log("Batch máximo seguro de ranking", {
      batchSize: selected.batchSize,
      estimatedGas: selected.estimatedGas.toString(),
      gasLimit: selected.gasLimit.toString(),
      maxTxGas: selected.maxTxGas.toString(),
      blockGasLimit: selected.blockGasLimit.toString()
    });
    const tx = await ranking.continueFinalization(selected.batchSize, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    console.log("Lote de ranking confirmado", {
      transactionHash: receipt.hash,
      winnersProcessed: (await ranking.winnerCount()).toString()
    });
  }

  if (!(await manager.isModuleOperational(seasonId, 6))) {
    console.log("Ranking finalizado. Procesamiento de premios pausado; se retomará cuando se reactive.");
    return;
  }
  let prizeVaultFinalized = await prizeVault.seasonFinalized(seasonId);
  while (!prizeVaultFinalized) {
    if (!(await manager.isModuleOperational(seasonId, 6))) {
      console.log("Procesamiento de premios pausado. El cursor queda preservado para la próxima ejecución.");
      return;
    }
    const selected = await selectMaxSafeBatch({
      provider: ethers.provider,
      maxBatch: 1,
      maxTxGas: process.env.MAX_TX_GAS ? BigInt(process.env.MAX_TX_GAS) : undefined,
      estimate: () => prizeVault.finalizeSeason.estimateGas(seasonId)
    });
    console.log("Gas seguro para asignación final de premios", {
      estimatedGas: selected.estimatedGas.toString(),
      gasLimit: selected.gasLimit.toString()
    });
    const tx = await prizeVault.finalizeSeason(seasonId, { gasLimit: selected.gasLimit });
    const receipt = await tx.wait();
    console.log("Lote de asignación de premios confirmado", { transactionHash: receipt.hash });
    prizeVaultFinalized = await prizeVault.seasonFinalized(seasonId);
  }

  console.log("Temporada cerrada y ranking congelado.", {
    seasonId: seasonId.toString(),
    winners: (await ranking.winnerCount()).toString(),
    productionFinalized: await production.productionFinalized(),
    rankingFinalized: await ranking.finalized(),
    prizeVaultFinalized
  });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
