"use strict";

/**
 * Selects the largest directly-estimated batch that fits a transaction gas cap.
 * Block utilization is deliberately not used as a transaction gas limit:
 * congestion affects inclusion/dispatch cadence, not the intrinsic tx cap.
 */
const DEFAULT_SAFETY_BPS = 12_500n;
const DEFAULT_BLOCK_SAMPLE = 5;

async function selectMaxSafeBatch({
  estimate,
  maxBatch,
  provider,
  maxTxGas,
  safetyBps = DEFAULT_SAFETY_BPS
}) {
  if (typeof estimate !== "function") throw new TypeError("estimate must be a function");
  if (!Number.isSafeInteger(maxBatch) || maxBatch < 1) throw new RangeError("maxBatch must be a positive safe integer");
  const safety = BigInt(safetyBps);
  if (safety < 10_000n || safety > 30_000n) throw new RangeError("Invalid gas safety basis points");

  const block = await provider.getBlock("latest");
  if (!block || block.gasLimit == null) throw new Error("Unable to read current block gas limit");
  // MAX_TX_GAS may be set to a provider-specific cap. Without one, use the
  // current protocol block limit as an upper bound and let eth_estimateGas
  // reject candidates that exceed the RPC's effective per-transaction cap.
  const txCap = maxTxGas == null ? BigInt(block.gasLimit) : BigInt(maxTxGas);
  if (txCap <= 0n || txCap > BigInt(block.gasLimit)) {
    throw new RangeError("maxTxGas must be positive and no greater than the current block gas limit");
  }
  const gasBudget = txCap * 10_000n / safety;

  let smallestError;
  for (let candidate = maxBatch; candidate >= 1; candidate--) {
    try {
      const estimatedGas = BigInt(await estimate(candidate));
      const bufferedGas = (estimatedGas * safety + 9_999n) / 10_000n;
      if (bufferedGas <= txCap) {
        return {
          batchSize: candidate,
          estimatedGas,
          gasLimit: bufferedGas,
          maxTxGas: txCap,
          blockGasLimit: BigInt(block.gasLimit),
          safetyBps: safety
        };
      }
    } catch (error) {
      smallestError = error;
    }
  }

  const error = new Error("No safe batch could be estimated within the transaction gas cap");
  if (smallestError) error.cause = smallestError;
  throw error;
}

/**
 * Measures recent block utilization to pace the keeper between confirmed
 * transactions. It never changes the transaction gas cap or claims a fixed
 * number of transactions can fit in a block.
 */
async function getAdaptiveDispatchDelayMs(provider, {
  sampleBlocks = DEFAULT_BLOCK_SAMPLE,
  lowUtilizationBps = 5_000,
  highUtilizationBps = 8_000,
  lowDelayMs = 0,
  mediumDelayMs = 1_000,
  highDelayMs = 3_000
} = {}) {
  if (!Number.isSafeInteger(sampleBlocks) || sampleBlocks < 1 || sampleBlocks > 20) {
    throw new RangeError("sampleBlocks must be between 1 and 20");
  }
  const latest = await provider.getBlockNumber();
  let totalBps = 0n;
  let count = 0;
  for (let offset = 0; offset < sampleBlocks && latest - offset >= 0; offset++) {
    const block = await provider.getBlock(latest - offset);
    if (!block || block.gasLimit == null || block.gasUsed == null || BigInt(block.gasLimit) === 0n) continue;
    totalBps += BigInt(block.gasUsed) * 10_000n / BigInt(block.gasLimit);
    count++;
  }
  if (count === 0) return { delayMs: mediumDelayMs, averageUtilizationBps: null, sampledBlocks: 0 };
  const averageUtilizationBps = Number(totalBps / BigInt(count));
  const delayMs = averageUtilizationBps >= highUtilizationBps
    ? highDelayMs
    : averageUtilizationBps >= lowUtilizationBps ? mediumDelayMs : lowDelayMs;
  return { delayMs, averageUtilizationBps, sampledBlocks: count };
}

async function waitForAdaptiveDispatch(provider, options) {
  const profile = await getAdaptiveDispatchDelayMs(provider, options);
  if (profile.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, profile.delayMs));
  }
  return profile;
}

module.exports = { selectMaxSafeBatch, getAdaptiveDispatchDelayMs, waitForAdaptiveDispatch };
