"use strict";

/**
 * Finds the largest batch whose estimated execution gas, including a safety
 * margin, fits within the configured share of the current block gas limit.
 * Estimation is a read-only eth_estimateGas simulation; no transaction is sent.
 */
const DEFAULT_SAFETY_BPS = 12_000n;
const DEFAULT_BLOCK_GAS_BUDGET_BPS = 8_500n;

async function selectMaxSafeBatch({
  estimate,
  maxBatch,
  provider,
  safetyBps = DEFAULT_SAFETY_BPS,
  blockGasBudgetBps = DEFAULT_BLOCK_GAS_BUDGET_BPS
}) {
  if (typeof estimate !== "function") throw new TypeError("estimate must be a function");
  if (!Number.isSafeInteger(maxBatch) || maxBatch < 1) throw new RangeError("maxBatch must be a positive safe integer");
  const safety = BigInt(safetyBps);
  const budgetBps = BigInt(blockGasBudgetBps);
  if (safety < 10_000n || budgetBps < 1n || budgetBps > 10_000n) {
    throw new RangeError("Invalid gas safety or block budget basis points");
  }

  const block = await provider.getBlock("latest");
  if (!block || block.gasLimit == null) throw new Error("Unable to read current block gas limit");
  const gasBudget = BigInt(block.gasLimit) * budgetBps / 10_000n;

  let best = 0;
  let bestEstimate = 0n;
  let smallestError;
  let low = 1;
  let high = maxBatch;

  // Binary search is valid because processing more entries cannot reduce the
  // upper gas envelope. Re-estimate immediately before every submitted batch.
  while (low <= high) {
    const candidate = Math.floor((low + high) / 2);
    try {
      const estimatedGas = BigInt(await estimate(candidate));
      const bufferedGas = (estimatedGas * safety + 9_999n) / 10_000n;
      if (bufferedGas <= gasBudget) {
        best = candidate;
        bestEstimate = estimatedGas;
        low = candidate + 1;
      } else {
        high = candidate - 1;
      }
    } catch (error) {
      smallestError = error;
      high = candidate - 1;
    }
  }

  if (best === 0) {
    const error = new Error("No safe batch could be estimated within the current block gas budget");
    if (smallestError) error.cause = smallestError;
    throw error;
  }
  return {
    batchSize: best,
    estimatedGas: bestEstimate,
    gasLimit: (bestEstimate * safety + 9_999n) / 10_000n,
    gasBudget
  };
}

module.exports = { selectMaxSafeBatch };
