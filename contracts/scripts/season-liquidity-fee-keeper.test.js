"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { FEE_INTERVAL_SECONDS, isCollectionDue } = require("./season-liquidity-fee-keeper");

test("daily LP fee keeper is due on first run", () => {
  assert.equal(isCollectionDue(0n, 1_800_000_000n), true);
});

test("daily LP fee keeper waits for the full 24-hour on-chain interval", () => {
  const last = 1_800_000_000n;
  assert.equal(isCollectionDue(last, last + 86_399n), false);
  assert.equal(isCollectionDue(last, last + 86_400n), true);
  assert.equal(isCollectionDue(last, last + 172_800n), true);
});
