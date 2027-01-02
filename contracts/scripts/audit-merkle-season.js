"use strict";

const { ethers } = require("ethers");
const { buildSeasonSnapshot } = require("./ranking-indexer");
const { selectMaxSafeBatch } = require("./auto-gas-batch");

const WORLD_CHAIN_ID = 480n;
const VAULT_ABI = [
  "function owner() view returns(address)",
  "function seasonManager() view returns(address)",
  "function rootPublished(uint256) view returns(bool)",
  "function seasonFinalized(uint256) view returns(bool)",
  "function authorizedAuditors(uint256,address) view returns(bool)",
  "function snapshotBlock(uint256) view returns(uint256)",
  "function merkleRoot(uint256) view returns(bytes32)",
  "function winnerCount(uint256) view returns(uint256)",
  "function totalAllocated(uint256) view returns(uint256)",
  "function prizePool(uint256) view returns(uint256)",
  "function auditCheckPassed(uint256,uint8) view returns(bool)",
  "function setAuditCheck(uint256,uint8,bool)"
];
const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function prizeVaultForSeason(uint256) view returns(address)",
  "function productionEngineForSeason(uint256) view returns(address)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)"
];

function assertSnapshotMatches(snapshot, expected) {
  const checks = {
    snapshotBlock: BigInt(snapshot.snapshotBlock) === BigInt(expected.snapshotBlock),
    root: snapshot.root.toLowerCase() === expected.root.toLowerCase(),
    winnerCount: BigInt(snapshot.winnerCount) === BigInt(expected.winnerCount),
    totalAllocated: BigInt(snapshot.totalAllocated) === BigInt(expected.totalAllocated),
    prizePool: BigInt(snapshot.prizePool) === BigInt(expected.prizePool)
  };
  return { passed: Object.values(checks).every(Boolean), checks };
}

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error("Missing required environment variable: " + name);
  return value.trim();
}

async function main() {
  const primaryRpc = required("WORLDCHAIN_RPC_URL");
  const auditRpc = required("WORLDCHAIN_AUDIT_RPC_URL");
  if (primaryRpc === auditRpc) throw new Error("The audit RPC must be a separately configured endpoint.");
  const managerAddress = ethers.getAddress(required("SEASON_MANAGER_ADDRESS"));
  const seasonId = BigInt(required("SEASON_ID"));
  if (seasonId <= 0n) throw new Error("SEASON_ID must be positive.");
  const deploymentBlockRaw = process.env[`DEPLOYMENT_BLOCK_${seasonId}`] || required("DEPLOYMENT_BLOCK");
  const deploymentBlock = Number(deploymentBlockRaw);
  if (!Number.isSafeInteger(deploymentBlock) || deploymentBlock < 0) throw new Error("Invalid deployment block.");
  const maxTxGas = BigInt(required("WORLDCHAIN_MAX_TX_GAS"));
  if (maxTxGas <= 0n) throw new Error("WORLDCHAIN_MAX_TX_GAS must be positive.");

  const privateKey = required("MERKLE_AUDITOR_PRIVATE_KEY");
  const expectedAuditor = ethers.getAddress(required("MERKLE_AUDITOR_ADDRESS"));
  const provider = new ethers.JsonRpcProvider(auditRpc);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== WORLD_CHAIN_ID) throw new Error("Merkle auditing is restricted to World Chain Mainnet (480).");
    const auditor = new ethers.Wallet(privateKey, provider);
    if (auditor.address.toLowerCase() !== expectedAuditor.toLowerCase()) {
      throw new Error("Auditor signer does not match MERKLE_AUDITOR_ADDRESS.");
    }

    const manager = new ethers.Contract(managerAddress, MANAGER_ABI, provider);
    const [managerOwner, vaultAddress, productionAddress, season] = await Promise.all([
      manager.owner(),
      manager.prizeVaultForSeason(seasonId),
      manager.productionEngineForSeason(seasonId),
      manager.seasons(seasonId)
    ]);
    if (vaultAddress === ethers.ZeroAddress || productionAddress === ethers.ZeroAddress || season.token === ethers.ZeroAddress) {
      throw new Error("Season closure modules are not configured.");
    }
    const vault = new ethers.Contract(vaultAddress, VAULT_ABI, auditor);
    const [vaultOwner, vaultManager, rootPublished, finalized, authorized] = await Promise.all([
      vault.owner(), vault.seasonManager(), vault.rootPublished(seasonId),
      vault.seasonFinalized(seasonId), vault.authorizedAuditors(seasonId, auditor.address)
    ]);
    if (managerOwner.toLowerCase() !== vaultOwner.toLowerCase() ||
        vaultManager.toLowerCase() !== managerAddress.toLowerCase()) {
      throw new Error("SeasonManager and MerklePrizeVault ownership/linkage do not match.");
    }
    if (!authorized) throw new Error("Auditor wallet is not authorized for this season.");
    if (finalized) {
      process.stdout.write(JSON.stringify({ status: "already-finalized", seasonId: seasonId.toString() }) + "\n");
      return;
    }
    if (!rootPublished) {
      process.stdout.write(JSON.stringify({ status: "root-not-published", seasonId: seasonId.toString() }) + "\n");
      return;
    }

    const [snapshotBlock, root, winnerCount, totalAllocated, prizePool] = await Promise.all([
      vault.snapshotBlock(seasonId), vault.merkleRoot(seasonId), vault.winnerCount(seasonId),
      vault.totalAllocated(seasonId), vault.prizePool(seasonId)
    ]);
    const snapshot = await buildSeasonSnapshot({
      provider,
      seasonManagerAddress: managerAddress,
      seasonId,
      fromBlock: deploymentBlock,
      snapshotBlock: Number(snapshotBlock)
    });
    const comparison = assertSnapshotMatches(snapshot, {
      snapshotBlock, root, winnerCount, totalAllocated, prizePool
    });
    const expectedChecks = [true, true, true];
    const currentChecks = await Promise.all([0, 1, 2].map(id => vault.auditCheckPassed(seasonId, id)));
    const results = [];
    for (let id = 0; id < 3; id++) {
      const desired = comparison.passed && expectedChecks[id];
      if (currentChecks[id] === desired) {
        results.push({ checkId: id, status: "unchanged", passed: desired });
        continue;
      }
      const selected = await selectMaxSafeBatch({
        provider,
        maxBatch: 1,
        maxTxGas,
        estimate: () => vault.setAuditCheck.estimateGas(seasonId, id, desired)
      });
      const tx = await vault.setAuditCheck(seasonId, id, desired, { gasLimit: selected.gasLimit });
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error("Audit attestation transaction failed for check " + id + ".");
      results.push({ checkId: id, status: "updated", passed: desired, transactionHash: receipt.hash });
    }

    const report = {
      status: comparison.passed ? "audit-passed" : "audit-mismatch",
      seasonId: seasonId.toString(),
      auditor: auditor.address,
      independentRpc: true,
      snapshotBlock: snapshot.snapshotBlock,
      computedRoot: snapshot.root,
      publishedRoot: root,
      winnerCount: snapshot.winnerCount,
      totalAllocated: snapshot.totalAllocated,
      prizePool: snapshot.prizePool,
      comparisons: comparison.checks,
      attestations: results
    };
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    if (!comparison.passed) throw new Error("Independent Merkle reconstruction does not match the published root and allocation.");
  } finally {
    await provider.destroy();
  }
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write("Merkle auditor error: " + (error.shortMessage || error.message || String(error)) + "\n");
    process.exitCode = 1;
  });
}

module.exports = { assertSnapshotMatches };
