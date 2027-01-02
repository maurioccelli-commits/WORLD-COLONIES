"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { assertSnapshotMatches, checkPrizeCalculations } = require("./audit-merkle-season");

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
