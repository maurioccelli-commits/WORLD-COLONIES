"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Interface, keccak256, toUtf8Bytes } = require("ethers");
const { createSafeBatch, createSafeTransaction, calculateSafeBatchChecksum } = require("./safe-transaction-builder");

const safe = "0x0000000000000000000000000000000000000001";
const target = "0x0000000000000000000000000000000000000002";

function safeReferenceSerialize(value) {
  if (Array.isArray(value)) return "[" + value.map(safeReferenceSerialize).join(",") + "]";
  if (typeof value === "object" && value !== null) {
    const keys = Object.keys(value).sort();
    let out = "{" + JSON.stringify(keys, (_key, item) => item === undefined ? null : item);
    for (const key of keys) out += safeReferenceSerialize(value[key]) + ",";
    return out + "}";
  }
  return JSON.stringify(value, (_key, item) => item === undefined ? null : item);
}

test("creates an importable Safe Transaction Builder batch with readable ABI calls and valid checksum", () => {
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
  const withoutChecksum = { ...batch, meta: { ...batch.meta } };
  delete withoutChecksum.meta.checksum;
  assert.equal(batch.meta.checksum, calculateSafeBatchChecksum(withoutChecksum));
  const referenceHash = keccak256(toUtf8Bytes(safeReferenceSerialize({
    ...withoutChecksum,
    meta: { ...withoutChecksum.meta, name: null }
  })));
  assert.equal(batch.meta.checksum, referenceHash, "checksum must match Safe Transaction Builder serialization");
  assert.match(batch.meta.checksum, /^0x[0-9a-f]{64}$/);

  const tampered = { ...withoutChecksum, transactions: [{ ...tx, value: "1" }] };
  assert.notEqual(batch.meta.checksum, calculateSafeBatchChecksum(tampered));
});

test("rejects invalid addresses, missing methods, and incomplete batches", () => {
  const iface = new Interface(["function ping(uint256 value)"]);
  assert.throws(() => createSafeTransaction("not-an-address", iface, "ping", [1]));
  assert.throws(() => createSafeTransaction(target, iface, "missing", []));
  assert.throws(() => createSafeTransaction(target, iface, "ping", []));
  assert.throws(() => createSafeBatch({ chainId: 4801, safeAddress: safe, transactions: [] }));
});
