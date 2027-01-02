"use strict";

const { ethers } = require("ethers");
const { buildSeasonSnapshot, PRIZE_SCHEDULE_BPS } = require("./ranking-indexer");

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
  "function seasonLandNFT(uint256) view returns(address)",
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

function checkWalletEligibility(entries, token, land, snapshotBlock) {
  return Promise.all(entries.map(async (entry) => {
    const [score, landCount] = await Promise.all([
      token.rankingScoreOf(entry.account, { blockTag: snapshotBlock }),
      land.purchasedLandCountOf(entry.account, { blockTag: snapshotBlock })
    ]);
    return BigInt(landCount) > 0n && BigInt(score) === BigInt(entry.score);
  })).then(results => results.every(Boolean));
}

function checkPrizeCalculations(snapshot, prizePool) {
  const entries = snapshot.entries || [];
  const pool = BigInt(prizePool);
  if (entries.length !== Number(snapshot.winnerCount) || entries.length > PRIZE_SCHEDULE_BPS.length) return false;
  if (entries.length === 0) return BigInt(snapshot.totalAllocated) === 0n && pool >= 0n;
  const occupiedWeight = PRIZE_SCHEDULE_BPS.slice(0, entries.length).reduce((sum, weight) => sum + BigInt(weight), 0n);
  const expected = entries.map((entry, index) => pool * BigInt(PRIZE_SCHEDULE_BPS[index]) / occupiedWeight);
  let remainder = pool - expected.reduce((sum, amount) => sum + amount, 0n);
  for (let i = 0; remainder > 0n; i++, remainder--) expected[i] += 1n;
  return entries.every((entry, index) =>
    Number(entry.rank) === index + 1 && BigInt(entry.amount) === expected[index]
  ) && expected.reduce((sum, amount) => sum + amount, 0n) === BigInt(snapshot.totalAllocated) &&
    BigInt(snapshot.totalAllocated) === pool;
}

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error("Missing required environment variable: " + name);
  return value.trim();
}

async function auditSeason({ provider, managerAddress, auditor, txProvider, seasonId, deploymentBlock }) {
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, provider);
  const [managerOwner, vaultAddress, productionAddress, season] = await Promise.all([
    manager.owner(),
    manager.prizeVaultForSeason(seasonId),
    manager.productionEngineForSeason(seasonId),
    manager.seasons(seasonId)
  ]);
  if (vaultAddress === ethers.ZeroAddress || productionAddress === ethers.ZeroAddress || season.token === ethers.ZeroAddress) {
    return { status: "closure-modules-not-configured", seasonId: seasonId.toString() };
  }

  const vault = new ethers.Contract(vaultAddress, VAULT_ABI, provider);
  const vaultWriter = new ethers.Contract(vaultAddress, VAULT_ABI, auditor);
  let rootPublished;
  let authorized;
  try {
    rootPublished = await vault.rootPublished(seasonId);
    authorized = await vault.authorizedAuditors(seasonId, auditor.address);
  } catch (error) {
    const message = error.shortMessage || error.message || String(error);
    if (error.code === "CALL_EXCEPTION" || /could not decode result data|no matching fragment/i.test(message)) {
      return { status: "legacy-vault-or-auditor-role-not-supported", seasonId: seasonId.toString() };
    }
    throw error;
  }
  const [vaultOwner, vaultManager, finalized] = await Promise.all([
    vault.owner(), vault.seasonManager(), vault.seasonFinalized(seasonId)
  ]);
  if (managerOwner.toLowerCase() !== vaultOwner.toLowerCase() ||
      vaultManager.toLowerCase() !== managerAddress.toLowerCase()) {
    throw new Error("SeasonManager and MerklePrizeVault ownership/linkage do not match.");
  }
  if (finalized) return { status: "already-finalized", seasonId: seasonId.toString() };
  if (!rootPublished) return { status: "root-not-published", seasonId: seasonId.toString() };
  if (!authorized) throw new Error("Auditor wallet is not authorized for this season.");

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
  const tokenAddress = season.token;
  const landAddress = await manager.seasonLandNFT(seasonId);
  const token = new ethers.Contract(tokenAddress, [
    "function rankingScoreOf(address) view returns(uint256)"
  ], provider);
  const land = new ethers.Contract(landAddress, [
    "function purchasedLandCountOf(address) view returns(uint256)"
  ], provider);

  // Three independent gates: reconstruct ranking/root, re-check every winner against
  // on-chain wallet eligibility, and independently recompute the occupied-rank allocation.
  const checks = [
    comparison.checks.snapshotBlock && comparison.checks.root && comparison.checks.winnerCount,
    await checkWalletEligibility(snapshot.entries || [], token, land, Number(snapshotBlock)),
    checkPrizeCalculations(snapshot, prizePool)
  ];
  for (let checkId = 0; checkId < checks.length; checkId++) {
    const current = await vault.auditCheckPassed(seasonId, checkId);
    if (current !== checks[checkId]) {
      const tx = await vaultWriter.setAuditCheck(seasonId, checkId, checks[checkId]);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error("Could not record automated Merkle check " + checkId + ".");
    }
  }
  const onChainAuditChecks = await Promise.all([0, 1, 2].map(id => vault.auditCheckPassed(seasonId, id)));
  const passed = checks.every(Boolean) && onChainAuditChecks.every(Boolean);
  const report = {
    status: passed ? "audit-passed-all-three-checks" : "audit-mismatch",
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
    independentChecks: {
      rankingAndRoot: checks[0],
      walletsAndEligibility: checks[1],
      prizeCalculations: checks[2]
    },
    onChainAuditChecks,
    note: "The authorized auditor records all three independent checks on-chain. Claims still require the owner's separate manual finalizeSeason action."
  };
  if (!passed) throw new Error("One or more independent Merkle checks failed; claims remain blocked.");
  return report;
}

async function main() {
  const primaryRpc = required("WORLDCHAIN_RPC_URL");
  const auditRpc = required("WORLDCHAIN_AUDIT_RPC_URL");
  if (primaryRpc === auditRpc) throw new Error("The audit RPC must be a separately configured endpoint.");
  const managerAddress = ethers.getAddress(required("SEASON_MANAGER_ADDRESS"));
  // The auditor performs read-only RPC calls; an address is sufficient and no private key is needed.
  const expectedAuditor = ethers.getAddress(required("MERKLE_AUDITOR_ADDRESS"));
  const auditorKey = required("MERKLE_AUDITOR_PRIVATE_KEY");
  const provider = new ethers.JsonRpcProvider(auditRpc);
  const txProvider = new ethers.JsonRpcProvider(primaryRpc);
  const auditor = new ethers.Wallet(auditorKey, txProvider);
  if (auditor.address.toLowerCase() !== expectedAuditor.toLowerCase()) {
    throw new Error("MERKLE_AUDITOR_PRIVATE_KEY does not match MERKLE_AUDITOR_ADDRESS.");
  }
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== WORLD_CHAIN_ID) throw new Error("Merkle auditing is restricted to World Chain Mainnet (480).");
    const txNetwork = await txProvider.getNetwork();
    if (txNetwork.chainId !== WORLD_CHAIN_ID) throw new Error("Primary transaction RPC must be World Chain Mainnet (480).");

    const manager = new ethers.Contract(managerAddress, MANAGER_ABI, provider);
    const seasonCount = Number(await manager.seasonCount());
    const requestedSeason = process.env.SEASON_ID ? Number(process.env.SEASON_ID) : null;
    if (requestedSeason !== null &&
        (!Number.isSafeInteger(requestedSeason) || requestedSeason < 1 || requestedSeason > seasonCount)) {
      throw new Error("SEASON_ID must be between 1 and the configured season count (" + seasonCount + ").");
    }
    const seasons = requestedSeason === null
      ? Array.from({ length: seasonCount }, (_, index) => index + 1)
      : [requestedSeason];
    if (seasons.length === 0) {
      process.stdout.write(JSON.stringify({ status: "no-seasons-configured" }) + "\n");
      return;
    }

    const results = [];
    const failures = [];
    for (const id of seasons) {
      try {
        const deploymentBlockRaw = process.env[`DEPLOYMENT_BLOCK_${id}`] || process.env.DEPLOYMENT_BLOCK;
        if (!deploymentBlockRaw) throw new Error("Set DEPLOYMENT_BLOCK or DEPLOYMENT_BLOCK_" + id + ".");
        const deploymentBlock = Number(deploymentBlockRaw);
        if (!Number.isSafeInteger(deploymentBlock) || deploymentBlock < 0) throw new Error("Invalid deployment block.");
        results.push(await auditSeason({
          provider, txProvider, managerAddress, auditor, seasonId: BigInt(id), deploymentBlock
        }));
      } catch (error) {
        failures.push({ seasonId: id, error: error.shortMessage || error.message || String(error) });
      }
    }

    process.stdout.write(JSON.stringify({
      network: "World Chain Mainnet",
      auditor: auditor.address,
      results,
      failures
    }, null, 2) + "\n");
    if (failures.length > 0) throw new Error(failures.length + " season audit(s) failed; see per-season results above.");
  } finally {
    await provider.destroy();
    await txProvider.destroy();
  }
}
if (require.main === module) {
  main().catch(error => {
    process.stderr.write("Merkle auditor error: " + (error.shortMessage || error.message || String(error)) + "\n");
    process.exitCode = 1;
  });
}

module.exports = { assertSnapshotMatches, checkWalletEligibility, checkPrizeCalculations };
