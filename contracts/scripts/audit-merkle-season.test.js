"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { assertSnapshotMatches } = require("./audit-merkle-season");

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
