"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { assertSnapshotMatches, checkPrizeCalculations, rankAuditRows, auditMerkleRoot } = require("./audit-merkle-season");

const expected = {
  snapshotBlock: 123456,
  root: "0x" + "ab".repeat(32),
  winnerCount: 100,
  totalAllocated: "100000000000000000000",
  prizePool: "100000000000000000000"
};

test("independent Merkle audit accepts an exact reconstruction", () => {
  const result = assertSnapshotMatches({
    snapshotBlock: 123456,
    root: "0x" + "AB".repeat(32),
    winnerCount: 100,
    totalAllocated: "100000000000000000000",
    prizePool: "100000000000000000000"
  }, expected);
  assert.equal(result.passed, true);
  assert.deepEqual(Object.values(result.checks), [true, true, true, true, true]);
});

test("independent Merkle audit rejects any root or allocation mismatch", () => {
  const result = assertSnapshotMatches({
    snapshotBlock: 123456,
    root: "0x" + "cd".repeat(32),
    winnerCount: 100,
    totalAllocated: "99999999999999999999",
    prizePool: "100000000000000000000"
  }, expected);
  assert.equal(result.passed, false);
  assert.equal(result.checks.root, false);
  assert.equal(result.checks.totalAllocated, false);
});


test("automated prize audit independently normalizes the occupied ranks", () => {
  const snapshot = {
    winnerCount: 3,
    totalAllocated: "3200",
    entries: [
      { rank: 1, amount: "1500" },
      { rank: 2, amount: "1000" },
      { rank: 3, amount: "700" }
    ]
  };
  assert.equal(checkPrizeCalculations(snapshot, 3200n), true);
});

test("automated prize audit redistributes vacant-rank shares proportionally", () => {
  const snapshot = {
    winnerCount: 2,
    totalAllocated: "1000",
    entries: [
      { rank: 1, amount: "600" },
      { rank: 2, amount: "400" }
    ]
  };
  assert.equal(checkPrizeCalculations(snapshot, 1000n), true);
  snapshot.entries[0].amount = "500";
  assert.equal(checkPrizeCalculations(snapshot, 1000n), false);
});

test("automated prize audit rejects a non-total allocation", () => {
  const snapshot = {
    winnerCount: 2,
    totalAllocated: "999",
    entries: [
      { rank: 1, amount: "600" },
      { rank: 2, amount: "399" }
    ]
  };
  assert.equal(checkPrizeCalculations(snapshot, 1000n), false);
});


test("independent auditor ranking applies score and tie-break ordering without indexer imports", () => {
  const rows = [
    { account: "0x0000000000000000000000000000000000000002", score: 5_000_000_000_000n, productionScore: 1n, theftScore: 0n, validTheftCount: 0n, lastScoreAccruedAt: 10n },
    { account: "0x0000000000000000000000000000000000000001", score: 5_000_000_000_000n, productionScore: 2n, theftScore: 0n, validTheftCount: 0n, lastScoreAccruedAt: 11n },
    { account: "0x0000000000000000000000000000000000000003", score: 6_000_000_000_000n, productionScore: 0n, theftScore: 0n, validTheftCount: 0n, lastScoreAccruedAt: 12n }
  ];
  const ranked = rankAuditRows(rows);
  assert.deepEqual(ranked.map(row => row.account), [
    "0x0000000000000000000000000000000000000003",
    "0x0000000000000000000000000000000000000001",
    "0x0000000000000000000000000000000000000002"
  ]);
});

test("independent auditor constructs a deterministic Merkle root", () => {
  const a = "0x" + "11".repeat(32);
  const b = "0x" + "22".repeat(32);
  assert.equal(auditMerkleRoot([a, b]), auditMerkleRoot([b, a]));
  assert.equal(auditMerkleRoot([]), "0x" + "0".repeat(64));
});
