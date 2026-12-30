"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { selectMaxSafeBatch, getAdaptiveDispatchDelayMs } = require("./auto-gas-batch");

function providerWithLimit(gasLimit, blocks = []) {
  return {
    getBlock: async (tag) => {
      if (tag === "latest") return { gasLimit: BigInt(gasLimit), gasUsed: 0n };
      return blocks[Number(tag)] || null;
    },
    getBlockNumber: async () => blocks.length - 1
  };
}

test("selects the largest batch under the independent transaction gas cap", async () => {
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(10_000_000n),
    maxTxGas: 1_000_000n,
    maxBatch: 100,
    safetyBps: 12_500n,
    estimate: async (size) => BigInt(size) * 8_000n
  });
  assert.equal(result.batchSize, 100);
  assert.equal(result.gasLimit, 1_000_000n);
  assert.equal(result.maxTxGas, 1_000_000n);
});

test("backs down when the RPC rejects oversized candidates", async () => {
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(10_000_000n),
    maxTxGas: 500_000n,
    maxBatch: 100,
    estimate: async (size) => {
      if (size > 20) throw new Error("RPC transaction gas cap");
      return BigInt(size) * 20_000n;
    }
  });
  assert.equal(result.batchSize, 20);
});

test("keeps scanning after a non-monotonic oversized estimate", async () => {
  const calls = [];
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(1_000_000n),
    maxTxGas: 500_000n,
    maxBatch: 100,
    safetyBps: 10_000n,
    estimate: async (size) => {
      calls.push(size);
      if (size >= 99) return 900_000n;
      return 100_000n + BigInt(size) * 1_000n;
    }
  });
  assert.equal(result.batchSize, 100 - 2);
  assert.deepEqual(calls, [100, 99, 98]);
});

test("selects smaller batches when estimates exceed the configured tx cap", async () => {
  for (const expected of [5, 10, 20, 50, 100]) {
    const txCap = 1_000_000n;
    const gasPerItem = txCap * 10_000n / (12_500n * BigInt(expected));
    const result = await selectMaxSafeBatch({
      provider: providerWithLimit(10_000_000n),
      maxTxGas: txCap,
      maxBatch: 100,
      estimate: async (size) => BigInt(size) * gasPerItem
    });
    assert.equal(result.batchSize, expected);
  }
});

test("uses the block limit only as an upper bound when no provider cap is configured", async () => {
  const result = await selectMaxSafeBatch({
    provider: providerWithLimit(1_000_000n),
    maxBatch: 10,
    safetyBps: 10_000n,
    estimate: async () => 100_000n
  });
  assert.equal(result.maxTxGas, 1_000_000n);
});

test("fails closed when even a one-item batch cannot be estimated", async () => {
  await assert.rejects(
    selectMaxSafeBatch({
      provider: providerWithLimit(1_000_000n),
      maxTxGas: 500_000n,
      maxBatch: 10,
      estimate: async () => { throw new Error("execution reverted"); }
    }),
    /No safe batch could be estimated/
  );
});

test("rejects invalid limits and transaction caps above block limit", async () => {
  await assert.rejects(
    selectMaxSafeBatch({ provider: providerWithLimit(1_000_000n), maxBatch: 0, estimate: async () => 1n }),
    /maxBatch/
  );
  await assert.rejects(
    selectMaxSafeBatch({ provider: providerWithLimit(1_000_000n), maxTxGas: 2_000_000n, maxBatch: 1, estimate: async () => 1n }),
    /maxTxGas/
  );
});

test("dispatch pacing follows recent block utilization, not raw tx counts", async () => {
  const provider = providerWithLimit(10_000_000n, [
    { gasLimit: 10_000_000n, gasUsed: 2_000_000n },
    { gasLimit: 10_000_000n, gasUsed: 4_000_000n },
    { gasLimit: 10_000_000n, gasUsed: 9_000_000n }
  ]);
  const profile = await getAdaptiveDispatchDelayMs(provider, { sampleBlocks: 3 });
  assert.equal(profile.averageUtilizationBps, 5_000);
  assert.equal(profile.delayMs, 1_000);
});

test("uses conservative pacing when recent block data is unavailable", async () => {
  const provider = {
    getBlockNumber: async () => 0,
    getBlock: async () => null
  };
  const profile = await getAdaptiveDispatchDelayMs(provider);
  assert.equal(profile.delayMs, 1_000);
  assert.equal(profile.averageUtilizationBps, null);
});
