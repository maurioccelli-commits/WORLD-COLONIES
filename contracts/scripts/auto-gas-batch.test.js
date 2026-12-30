"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { selectMaxSafeBatch } = require("./auto-gas-batch");

function providerWithLimit(gasLimit) {
  return { getBlock: async () => ({ gasLimit: BigInt(gasLimit) }) };
}

test("selects the largest batch that fits the buffered block gas budget", async () => {
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(1_000_000n),
    maxBatch: 100,
    safetyBps: 12_000n,
    blockGasBudgetBps: 8_500n,
    estimate: async (size) => BigInt(size) * 8_000n
  });
  // 100 => 960,000 buffered gas; 88 => 844,800; 89 => 854,400.
  assert.equal(result.batchSize, 88);
  assert.equal(result.gasLimit, 844_800n);
});

test("uses the contract maximum when every allowed batch fits", async () => {
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(10_000_000n),
    maxBatch: 100,
    estimate: async (size) => BigInt(size) * 1_000n
  });
  assert.equal(result.batchSize, 100);
});

test("backs down when larger estimates fail or exceed the gas budget", async () => {
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(1_000_000n),
    maxBatch: 100,
    estimate: async (size) => {
      if (size > 20) throw new Error("simulated out of gas");
      return BigInt(size) * 20_000n;
    }
  });
  assert.equal(result.batchSize, 20);
});

test("selects each permitted batch ceiling from 5 through 100", async () => {
  for (const expected of [5, 10, 20, 50, 100]) {
    const gasBudget = 8_500_000n;
    const gasPerItem = gasBudget * 10_000n / (12_000n * BigInt(expected));
    const result = await selectMaxSafeBatch({
      provider: providerWithLimit(10_000_000n),
      maxBatch: 100,
      estimate: async (size) => BigInt(size) * gasPerItem
    });
    assert.equal(result.batchSize, expected);
  }
});

test("checks candidates from the contractual maximum downward and picks the exact maximum", async () => {
  const calls = [];
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(1_000_000n),
    maxBatch: 100,
    safetyBps: 10_000n,
    blockGasBudgetBps: 8_500n,
    estimate: async (size) => {
      calls.push(size);
      // Deliberately non-monotonic estimates: 100 and 99 are too large,
      // 98 fits, and the selector must stop at the first feasible size.
      if (size >= 99) return 900_000n;
      return 100_000n + BigInt(size) * 1_000n;
    }
  });
  assert.equal(result.batchSize, 98);
  assert.deepEqual(calls, [100, 99, 98]);
});

test("fails closed when even a one-item batch cannot be estimated", async () => {
  await assert.rejects(
    selectMaxSafeBatch({
      provider: providerWithLimit(1_000_000n),
      maxBatch: 100,
      estimate: async () => { throw new Error("execution reverted"); }
    }),
    /No safe batch could be estimated/
  );
});

test("rejects invalid limits and missing block gas data", async () => {
  await assert.rejects(
    selectMaxSafeBatch({ provider: providerWithLimit(1_000_000n), maxBatch: 0, estimate: async () => 1n }),
    /maxBatch/
  );
  await assert.rejects(
    selectMaxSafeBatch({ provider: { getBlock: async () => null }, maxBatch: 10, estimate: async () => 1n }),
    /block gas limit/
  );
});
