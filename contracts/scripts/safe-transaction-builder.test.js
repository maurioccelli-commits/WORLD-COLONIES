"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Interface } = require("ethers");
const { createSafeBatch, createSafeTransaction } = require("./safe-transaction-builder");

const safe = "0x0000000000000000000000000000000000000001";
const target = "0x0000000000000000000000000000000000000002";

test("creates an importable Safe Transaction Builder batch with readable ABI calls", () => {
  const iface = new Interface(["function setPrizeSchedule(uint256 seasonId,uint16[] sharesBps)"]);
  const tx = createSafeTransaction(target, iface, "setPrizeSchedule", [7n, [2000, 1500, 1000]]);
  assert.equal(tx.to, target);
  assert.equal(tx.value, "0");
  assert.equal(tx.data, null);
  assert.equal(tx.contractMethod.name, "setPrizeSchedule");
  assert.deepEqual(tx.contractMethod.inputs.map(input => input.name), ["seasonId", "sharesBps"]);
  assert.equal(tx.contractInputsValues.seasonId, "7");
  assert.equal(tx.contractInputsValues.sharesBps, "[2000,1500,1000]");

  const batch = createSafeBatch({
    chainId: 4801, safeAddress: safe, creatorAddress: "",
    name: "Test batch", description: "Read-only test", transactions: [tx], createdAt: 1
  });
  assert.equal(batch.version, "1.0");
  assert.equal(batch.chainId, "4801");
  assert.equal(batch.meta.createdFromSafeAddress, safe);
  assert.equal(batch.meta.createdFromOwnerAddress, "");
  assert.equal(batch.transactions.length, 1);
});

test("rejects invalid addresses, missing methods, and incomplete batches", () => {
  const iface = new Interface(["function ping(uint256 value)"]);
  assert.throws(() => createSafeTransaction("not-an-address", iface, "ping", [1]));
  assert.throws(() => createSafeTransaction(target, iface, "missing", []));
  assert.throws(() => createSafeTransaction(target, iface, "ping", []));
  assert.throws(() => createSafeBatch({ chainId: 4801, safeAddress: safe, transactions: [] }));
});
