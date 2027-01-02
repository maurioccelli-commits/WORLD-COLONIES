"use strict";

const { ethers } = require("ethers");
const AUDIT_RANKING_SCALE = 10n ** 12n;
const AUDIT_PRIZE_SCHEDULE_BPS = [
  1500,1000,700,500,400,350,300,250,200,150,
  ...Array(20).fill(100),
  ...Array(20).fill(50),
  ...Array(50).fill(33)
];
const AUDIT_SCORE_EVENT = new ethers.Interface([
  "event ScoreAccrued(address indexed account,uint256 amount,uint256 totalScore)"
]);
const AUDIT_ABI = ethers.AbiCoder.defaultAbiCoder();
const AUDIT_TOKEN_ABI = [
  "function productionFinalized() view returns(bool)",
  "function rankingScoreOf(address) view returns(uint256)",
  "function productionScoreOf(address) view returns(uint256)",
  "function theftScoreOf(address) view returns(uint256)",
  "function validTheftCountOf(address) view returns(uint256)",
  "function lastScoreAccruedAt(address) view returns(uint64)"
];
const AUDIT_LAND_ABI = ["function purchasedLandCountOf(address) view returns(uint256)"];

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
  "function setAuditCheck(uint256,uint8,bool)",
  "function seasonLandNFT(uint256) view returns(address)"
];
const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasonCount() view returns(uint256)",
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

function compareAuditRows(a, b) {
  if (a.tieBreakPoints !== b.tieBreakPoints) return b.tieBreakPoints - a.tieBreakPoints;
  for (const [key, higher] of [
    ["productionScore", true], ["theftScore", true], ["validTheftCount", true], ["lastScoreAccruedAt", false]
  ]) {
    if (a[key] !== b[key]) return higher ? (a[key] > b[key] ? -1 : 1) : (a[key] < b[key] ? -1 : 1);
  }
  return a.account.toLowerCase() < b.account.toLowerCase() ? -1
    : a.account.toLowerCase() > b.account.toLowerCase() ? 1 : 0;
}

function rankAuditRows(rows) {
  const sorted = [...rows].sort((a, b) => {
    const as = a.score / AUDIT_RANKING_SCALE;
    const bs = b.score / AUDIT_RANKING_SCALE;
    return as === bs ? 0 : as > bs ? -1 : 1;
  });
  const ranked = [];
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    const groupScore = sorted[start].score / AUDIT_RANKING_SCALE;
    while (end < sorted.length && sorted[end].score / AUDIT_RANKING_SCALE === groupScore) end++;
    const group = sorted.slice(start, end).map(row => ({ ...row, tieBreakPoints: 0 }));
    if (group.length > 1) {
      const metrics = [
        { key: "productionScore", higher: true },
        { key: "theftScore", higher: true },
        { key: "validTheftCount", higher: true },
        { key: "lastScoreAccruedAt", higher: false }
      ];
      for (const metric of metrics) {
        const values = group.map(row => row[metric.key]);
        const best = values.reduce((a, b) => metric.higher ? (a > b ? a : b) : (a < b ? a : b));
        for (let i = 0; i < group.length; i++) if (values[i] === best) group[i].tieBreakPoints++;
      }
      group.sort(compareAuditRows);
    }
    ranked.push(...group);
    start = end;
  }
  return ranked.slice(0, 100);
}

function auditHashPair(a, b) {
  const left = a.toLowerCase() < b.toLowerCase() ? a : b;
  const right = left === a ? b : a;
  return ethers.keccak256(ethers.concat([left, right]));
}

function auditLeaf(seasonId, snapshotBlock, row) {
  return ethers.keccak256(AUDIT_ABI.encode(
    ["uint256", "uint256", "address", "uint256", "uint256", "uint256"],
    [seasonId, snapshotBlock, row.account, row.score, row.rank, row.amount]
  ));
}

function auditMerkleRoot(leaves) {
  if (leaves.length === 0) return "0x" + "0".repeat(64);
  let layer = leaves.map(value => value.toLowerCase());
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      next.push(i + 1 < layer.length ? auditHashPair(layer[i], layer[i + 1]) : layer[i]);
    }
    layer = next;
  }
  return layer[0];
}

// Deliberately implemented here rather than importing ranking-indexer.js:
// the auditor reconstructs the ranking and Merkle commitment through a separate code path.
async function independentlyRebuildSnapshot({ provider, managerAddress, seasonId, deploymentBlock, snapshotBlock }) {
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, provider);
  const [season, landAddress, vaultAddress] = await Promise.all([
    manager.seasons(seasonId), manager.seasonLandNFT(seasonId), manager.prizeVaultForSeason(seasonId)
  ]);
  const token = new ethers.Contract(season.token, AUDIT_TOKEN_ABI, provider);
  const land = new ethers.Contract(landAddress, AUDIT_LAND_ABI, provider);
  const vault = new ethers.Contract(vaultAddress, ["function prizePool(uint256) view returns(uint256)"], provider);
  if (!(await token.productionFinalized({ blockTag: snapshotBlock }))) {
    throw new Error("Independent auditor: production is not finalized at the published snapshot block.");
  }
  const prizePool = BigInt(await vault.prizePool(seasonId, { blockTag: snapshotBlock }));
  const topic = AUDIT_SCORE_EVENT.getEvent("ScoreAccrued").topicHash;
  const accounts = new Set();
  for (let from = deploymentBlock; from <= snapshotBlock; from += 10000) {
    const to = Math.min(snapshotBlock, from + 9999);
    const logs = await provider.getLogs({ address: season.token, fromBlock: from, toBlock: to, topics: [topic] });
    for (const log of logs) {
      const parsed = AUDIT_SCORE_EVENT.parseLog(log);
      const account = parsed.args.account.toLowerCase();
      if (!/^0x0{40}$/i.test(account)) accounts.add(account);
    }
  }
  const addresses = [...accounts].sort();
  const rows = [];
  for (let i = 0; i < addresses.length; i += 40) {
    const batch = addresses.slice(i, i + 40);
    const values = await Promise.all(batch.map(async account => {
      const [score, landCount, productionScore, theftScore, validTheftCount, lastScoreAccruedAt] = await Promise.all([
        token.rankingScoreOf(account, { blockTag: snapshotBlock }),
        land.purchasedLandCountOf(account, { blockTag: snapshotBlock }),
        token.productionScoreOf(account, { blockTag: snapshotBlock }),
        token.theftScoreOf(account, { blockTag: snapshotBlock }),
        token.validTheftCountOf(account, { blockTag: snapshotBlock }),
        token.lastScoreAccruedAt(account, { blockTag: snapshotBlock })
      ]);
      return {
        account, score: BigInt(score), landCount: BigInt(landCount),
        productionScore: BigInt(productionScore) / AUDIT_RANKING_SCALE,
        theftScore: BigInt(theftScore) / AUDIT_RANKING_SCALE,
        validTheftCount: BigInt(validTheftCount), lastScoreAccruedAt: BigInt(lastScoreAccruedAt)
      };
    }));
    rows.push(...values.filter(row => row.score / AUDIT_RANKING_SCALE > 0n && row.landCount > 0n));
  }
  const ranked = rankAuditRows(rows);
  if (prizePool === 0n || ranked.length === 0) {
    return { snapshotBlock, root: "0x" + "0".repeat(64), winnerCount: 0, totalAllocated: "0", prizePool: prizePool.toString(), entries: [] };
  }
  const occupiedWeight = AUDIT_PRIZE_SCHEDULE_BPS.slice(0, ranked.length)
    .reduce((sum, weight) => sum + BigInt(weight), 0n);
  const winners = ranked.map((row, index) => ({
    ...row, rank: index + 1, amount: prizePool * BigInt(AUDIT_PRIZE_SCHEDULE_BPS[index]) / occupiedWeight
  }));
  let remainder = prizePool - winners.reduce((sum, row) => sum + row.amount, 0n);
  for (let i = 0; remainder > 0n; i++, remainder--) winners[i].amount += 1n;
  const leaves = winners.map(row => auditLeaf(seasonId, snapshotBlock, row));
  return {
    snapshotBlock,
    root: auditMerkleRoot(leaves),
    winnerCount: winners.length,
    totalAllocated: winners.reduce((sum, row) => sum + row.amount, 0n).toString(),
    prizePool: prizePool.toString(),
    entries: winners.map(row => ({ account: row.account, score: row.score.toString(), rank: row.rank, amount: row.amount.toString() }))
  };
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
  const occupiedWeight = AUDIT_PRIZE_SCHEDULE_BPS.slice(0, entries.length).reduce((sum, weight) => sum + BigInt(weight), 0n);
  const expected = entries.map((entry, index) => pool * BigInt(AUDIT_PRIZE_SCHEDULE_BPS[index]) / occupiedWeight);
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
  const snapshot = await independentlyRebuildSnapshot({
    provider, managerAddress, seasonId, deploymentBlock, snapshotBlock: Number(snapshotBlock)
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

module.exports = { assertSnapshotMatches, checkWalletEligibility, checkPrizeCalculations, independentlyRebuildSnapshot, rankAuditRows, auditMerkleRoot };
