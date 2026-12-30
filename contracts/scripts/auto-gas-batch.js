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

  // Probe from the contractual maximum down. This does not assume gas is
  // perfectly monotonic across batches; the first feasible candidate is the
  // largest one that was directly estimated.
  for (let candidate = maxBatch; candidate >= 1; candidate--) {
    try {
      const estimatedGas = BigInt(await estimate(candidate));
      const bufferedGas = (estimatedGas * safety + 9_999n) / 10_000n;
      if (bufferedGas <= gasBudget) {
        best = candidate;
        bestEstimate = estimatedGas;
        break;
      }
    } catch (error) {
      smallestError = error;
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
