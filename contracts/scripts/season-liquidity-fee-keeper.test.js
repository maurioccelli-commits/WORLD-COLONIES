"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { FEE_INTERVAL_SECONDS, isCollectionDue, parseManagerAddresses } = require("./season-liquidity-fee-keeper");

test("daily LP fee keeper is due on first run", () => {
  assert.equal(isCollectionDue(0n, 1_800_000_000n), true);
});

test("daily LP fee keeper waits for the full 24-hour on-chain interval", () => {
  const last = 1_800_000_000n;
  assert.equal(isCollectionDue(last, last + 86_399n), false);
  assert.equal(isCollectionDue(last, last + 86_400n), true);
  assert.equal(isCollectionDue(last, last + 172_800n), true);
});

test("daily LP fee keeper accepts every season liquidity manager", () => {
  assert.deepEqual(
    parseManagerAddresses(" 0x0000000000000000000000000000000000000001,0x0000000000000000000000000000000000000002 "),
    ["0x0000000000000000000000000000000000000001", "0x0000000000000000000000000000000000000002"]
  );
});

test("daily LP fee keeper rejects empty and duplicate manager lists", () => {
  assert.throws(() => parseManagerAddresses(" , "), /At least one/);
  assert.throws(() => parseManagerAddresses("0x0000000000000000000000000000000000000001,0x0000000000000000000000000000000000000001"), /Duplicate/);
});

test("fee keeper manager configuration uses only the plural environment variable", () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(require.resolve("./season-liquidity-fee-keeper.js"), "utf8");
  assert.match(source, /parseManagerAddresses\(process\.env\.SEASON_LIQUIDITY_MANAGER_ADDRESSES\)/);
  assert.doesNotMatch(source, /process\.env\.SEASON_LIQUIDITY_MANAGER_ADDRESS\s*\|\|/);
});
