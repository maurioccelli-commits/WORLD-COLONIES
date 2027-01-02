"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");
const { buildSeasonSnapshot } = require("./ranking-indexer");
const { selectMaxSafeBatch, waitForAdaptiveDispatch } = require("./auto-gas-batch");

const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasonCount() view returns(uint256)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function productionEngineForSeason(uint256) view returns(address)",
  "function prizeVaultForSeason(uint256) view returns(address)",
  "function isModuleOperational(uint256,uint8) view returns(bool)"
];
const TOKEN_ABI = ["function productionFinalized() view returns(bool)"];
const PRODUCTION_ABI = [
  "function seasonId() view returns(uint256)",
  "function seasonManager() view returns(address)",
  "function productionFinalized() view returns(bool)",
  "function MAX_LAND_IDS_PER_FINALIZATION() view returns(uint256)",
  "function finalizeSeason(uint256 maxLandIds)"
];
const VAULT_ABI = [
  "function owner() view returns(address)",
  "function seasonManager() view returns(address)",
  "function rootPublished(uint256) view returns(bool)",
  "function authorizedFinalizers(uint256,address) view returns(bool)",
  "function publishedAt(uint256) view returns(uint256)",
  "function auditCheckPassed(uint256,uint8) view returns(bool)",
  "function seasonFinalized(uint256) view returns(bool)",
  "function publishMerkleRoot(uint256,bytes32,uint256,uint256,uint256)",
  "function finalizeSeason(uint256)",
  "function MERKLE_REVIEW_PERIOD() view returns(uint64)"
];
const ZERO = ethers.ZeroAddress.toLowerCase();

function outputPathForSeason(seasonId) {
  const configured = process.env.MERKLE_RANKING_OUTPUT_PATH || "merkle-ranking-season-{seasonId}.json";
  if (configured.includes("{seasonId}")) return path.resolve(configured.replaceAll("{seasonId}", String(seasonId)));
  const extension = path.extname(configured);
  const stem = configured.slice(0, configured.length - extension.length);
  return path.resolve(`${stem}-season-${seasonId}${extension}`);
}

async function processSeason({ manager, managerOwner, provider, operator, seasonId, deploymentBlock }) {
  const [season, productionAddress, vaultAddress] = await Promise.all([
    manager.seasons(seasonId),
    manager.productionEngineForSeason(seasonId),
    manager.prizeVaultForSeason(seasonId)
  ]);
  if (!season.token || season.token.toLowerCase() === ZERO || productionAddress.toLowerCase() === ZERO || vaultAddress.toLowerCase() === ZERO) {
    console.log(`Season ${seasonId}: closure modules are not configured; skipped.`);
    return;
  }

  const production = new ethers.Contract(productionAddress, PRODUCTION_ABI, operator);
  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, operator);
  const [vaultOwner, productionSeason, productionManager, vaultManager] = await Promise.all([
    vault.owner(), production.seasonId(), production.seasonManager(), vault.seasonManager()
  ]);
  if (managerOwner.toLowerCase() !== vaultOwner.toLowerCase()) {
    throw new Error(`Season ${seasonId}: SeasonManager and MerklePrizeVault must share the same administrator.`);
  }
  if (productionManager.toLowerCase() !== manager.target.toLowerCase() ||
      vaultManager.toLowerCase() !== manager.target.toLowerCase() || BigInt(productionSeason) !== BigInt(seasonId)) {
    throw new Error(`Season ${seasonId}: registered closure modules do not match the SeasonManager.`);
  }

  if (await vault.seasonFinalized(seasonId)) {
    console.log(`Season ${seasonId}: Merkle finality is already complete.`);
    return;
  }
  const latest = await provider.getBlock("latest");
  if (BigInt(latest.timestamp) < BigInt(season.endTime)) {
    console.log(`Season ${seasonId}: still active; skipped.`);
    return;
  }

  let rootPublished;
  try {
    rootPublished = await vault.rootPublished(seasonId);
  } catch {
    console.log(`Season ${seasonId}: registered vault is legacy/non-Merkle; use its legacy finalizer and skip.`);
    return;
  }
  const isOwner = operator.address.toLowerCase() === vaultOwner.toLowerCase();
  const canPublishRoot = isOwner || await vault.authorizedFinalizers(seasonId, operator.address);
  if (!rootPublished && !canPublishRoot) {
    console.log(`Season ${seasonId}: finalizer wallet is not authorized for root publication; skipped.`);
    return;
  }

  if (!(await production.productionFinalized())) {
    if (!(await manager.isModuleOperational(seasonId, 2))) {
      console.log(`Season ${seasonId}: production finalization is paused; skipped.`);
      return;
    }
    let batches = 0;
    let lastReceipt = null;
    while (!(await production.productionFinalized())) {
      const dispatch = await waitForAdaptiveDispatch(provider);
      const selected = await selectMaxSafeBatch({
        provider,
        maxBatch: Number(await production.MAX_LAND_IDS_PER_FINALIZATION()),
        maxTxGas: process.env.MAX_TX_GAS ? BigInt(process.env.MAX_TX_GAS) : undefined,
        estimate: (size) => production.finalizeSeason.estimateGas(size)
      });
      console.log("Season " + seasonId + ": adaptive dispatch profile", dispatch);
      console.log(`Season ${seasonId}: selected maximum safe production batch ${selected.batchSize}; estimated gas ${selected.estimatedGas}; transaction gas cap ${selected.maxTxGas}; block gas limit ${selected.blockGasLimit}.`);
      const tx = await production.finalizeSeason(selected.batchSize, { gasLimit: selected.gasLimit });
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error(`Season ${seasonId}: production finalization transaction failed.`);
      lastReceipt = receipt;
      batches++;
    }
    if (lastReceipt) {
      const confirmations = Math.max(1, Number(process.env.INDEXER_CONFIRMATIONS || 6));
      if (confirmations > 1) await provider.waitForTransaction(lastReceipt.hash, confirmations);
    }
    console.log(`Season ${seasonId}: production finalized in ${batches} bounded batches.`);
  }

  const token = new ethers.Contract(season.token, TOKEN_ABI, provider);
  if (!(await token.productionFinalized())) throw new Error(`Season ${seasonId}: token and production finalization states do not match.`);

  if (!rootPublished) {
    if (!(await manager.isModuleOperational(seasonId, 5)) || !(await manager.isModuleOperational(seasonId, 6))) {
      console.log(`Season ${seasonId}: ranking or prize processing is paused; root publication skipped.`);
      return;
    }
    const seasonDeploymentBlock = process.env[`DEPLOYMENT_BLOCK_${seasonId}`] || deploymentBlock;
    if (!seasonDeploymentBlock) throw new Error(`Season ${seasonId}: set DEPLOYMENT_BLOCK or DEPLOYMENT_BLOCK_${seasonId}.`);
    const fromBlock = Number(seasonDeploymentBlock);
    if (!Number.isSafeInteger(fromBlock) || fromBlock < 0) throw new Error(`Season ${seasonId}: invalid deployment block.`);
    const snapshot = await buildSeasonSnapshot({
      provider,
      seasonManagerAddress: manager.target,
      seasonId,
      fromBlock
    });
    const output = outputPathForSeason(seasonId);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(snapshot, null, 2) + "\n", { mode: 0o600 });
    const publishGas = await selectMaxSafeBatch({
      provider,
      maxBatch: 1,
      maxTxGas: process.env.MAX_TX_GAS ? BigInt(process.env.MAX_TX_GAS) : undefined,
      estimate: () => vault.publishMerkleRoot.estimateGas(
        seasonId, snapshot.root, snapshot.snapshotBlock, snapshot.winnerCount, BigInt(snapshot.totalAllocated)
      )
    });
    const publish = await vault.publishMerkleRoot(
      seasonId, snapshot.root, snapshot.snapshotBlock, snapshot.winnerCount, BigInt(snapshot.totalAllocated),
      { gasLimit: publishGas.gasLimit }
    );
    const receipt = await publish.wait();
    if (!receipt || receipt.status !== 1) throw new Error(`Season ${seasonId}: Merkle root publication failed.`);
    rootPublished = true;
    console.log(`Season ${seasonId}: Merkle root published for review:`, snapshot.root, "snapshot block", snapshot.snapshotBlock, "winners", snapshot.winnerCount);
  }

  if (!(await manager.isModuleOperational(seasonId, 5)) || !(await manager.isModuleOperational(seasonId, 6))) {
    console.log(`Season ${seasonId}: ranking or prize processing is paused; finalization remains pending.`);
    return;
  }

  const auditChecks = await Promise.all([0, 1, 2].map(checkId => vault.auditCheckPassed(seasonId, checkId)));
  if (!auditChecks.every(Boolean)) {
    console.log(`Season ${seasonId}: independent auditor checks are incomplete; claim activation remains locked.`);
    return;
  }

  const canFinalize = isOwner || await vault.authorizedFinalizers(seasonId, operator.address);
  if (!canFinalize) {
    console.log(`Season ${seasonId}: finalizer wallet is not authorized to activate claims; skipped.`);
    return;
  }

  const [publishedAt, reviewPeriod, finalizationBlock] = await Promise.all([
    vault.publishedAt(seasonId),
    vault.MERKLE_REVIEW_PERIOD(),
    provider.getBlock("latest")
  ]);
  const availableAt = BigInt(publishedAt) + BigInt(reviewPeriod);
  if (BigInt(finalizationBlock.timestamp) < availableAt) {
    console.log(`Season ${seasonId}: independent checks passed; 24-hour public review ends at ${availableAt}. Claims remain locked.`);
    return;
  }

  const finalizeGas = await selectMaxSafeBatch({
    provider,
    maxBatch: 1,
    maxTxGas: process.env.MAX_TX_GAS ? BigInt(process.env.MAX_TX_GAS) : undefined,
    estimate: () => vault.finalizeSeason.estimateGas(seasonId)
  });
  const finalizeTx = await vault.finalizeSeason(seasonId, { gasLimit: finalizeGas.gasLimit });
  const finalizeReceipt = await finalizeTx.wait();
  if (!finalizeReceipt || finalizeReceipt.status !== 1) {
    throw new Error(`Season ${seasonId}: automatic Merkle claim activation failed.`);
  }
  console.log(`Season ${seasonId}: Merkle claims automatically activated after independent checks and the 24-hour review.`);
}

async function main() {
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 480) throw new Error("Merkle season finalization is restricted to World Chain Mainnet (480).");
  if (!process.env.SEASON_MANAGER_ADDRESS) throw new Error("Missing required environment variable: SEASON_MANAGER_ADDRESS");
  const [operator] = await ethers.getSigners();
  if (process.env.MERKLE_FINALIZER_ADDRESS &&
      operator.address.toLowerCase() !== ethers.getAddress(process.env.MERKLE_FINALIZER_ADDRESS).toLowerCase()) {
    throw new Error("Finalizer signer does not match MERKLE_FINALIZER_ADDRESS.");
  }
  const manager = new ethers.Contract(process.env.SEASON_MANAGER_ADDRESS, MANAGER_ABI, operator);
  const managerOwner = await manager.owner();
  const seasonCount = Number(await manager.seasonCount());
  const requestedSeason = process.env.SEASON_ID ? Number(process.env.SEASON_ID) : null;
  const deploymentBlock = process.env.DEPLOYMENT_BLOCK || "";
  if (requestedSeason !== null && (!Number.isSafeInteger(requestedSeason) || requestedSeason < 1 || requestedSeason > seasonCount)) {
    throw new Error(`SEASON_ID must be between 1 and the configured season count (${seasonCount}).`);
  }
  const seasons = requestedSeason === null
    ? Array.from({ length: seasonCount }, (_, index) => index + 1)
    : [requestedSeason];
  if (seasons.length === 0) {
    console.log("No seasons are configured; no transaction was sent.");
    return;
  }
  for (const seasonId of seasons) {
    await processSeason({
      manager, managerOwner, provider: ethers.provider, operator,
      seasonId: BigInt(seasonId), deploymentBlock
    });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });