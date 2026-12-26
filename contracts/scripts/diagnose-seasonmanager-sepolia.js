const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");
const { ethers } = hre;

const APPROVED_DEPLOYER = "0xB893c1812872C9fAae545c58212b26b5929B96f8";
const REPORT_PATH = process.env.DIAGNOSTIC_REPORT_PATH ||
  path.join(process.cwd(), "seasonmanager-diagnostic-report.json");
const PROBE_ROUNDS = 3;

function errorDetails(error) {
  const result = {};
  for (const key of ["name", "code", "shortMessage", "message", "reason", "data", "transaction", "info", "error"]) {
    if (error && error[key] !== undefined) {
      try {
        result[key] = JSON.parse(JSON.stringify(error[key], (_, value) =>
          typeof value === "bigint" ? value.toString() : value
        ));
      } catch {
        result[key] = String(error[key]);
      }
    }
  }
  return result;
}

function serializable(value) {
  return JSON.parse(JSON.stringify(value, (_, item) =>
    typeof item === "bigint" ? item.toString() : item
  ));
}

async function probe(provider, label, tx) {
  const results = [];
  for (let attempt = 1; attempt <= PROBE_ROUNDS; attempt++) {
    const entry = { attempt };
    try {
      const estimate = await provider.estimateGas(tx);
      entry.ethEstimateGas = { ok: true, gas: estimate.toString() };
    } catch (error) {
      entry.ethEstimateGas = { ok: false, error: errorDetails(error) };
    }
    try {
      const returned = await provider.call(tx);
      entry.ethCall = {
        ok: true,
        returnedBytes: ethers.getBytes(returned).length,
        returnDataHash: ethers.keccak256(returned)
      };
    } catch (error) {
      entry.ethCall = { ok: false, error: errorDetails(error) };
    }
    results.push(entry);
  }
  return { label, transaction: serializable(tx), results };
}

async function findBlockAtOrBeforeTimestamp(provider, targetTimestamp, latestBlockNumber) {
  let low = 0;
  let high = latestBlockNumber;
  let answer = null;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const block = await provider.getBlock(mid);
    if (!block) throw new Error("Could not read block " + mid + " during historical lookup");
    if (block.timestamp <= targetTimestamp) {
      answer = block;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return answer;
}

async function historicalProbe(provider, tx, blockTag, label) {
  const result = { label, blockTag, transaction: serializable(tx) };
  try {
    const gas = await provider.send("eth_estimateGas", [serializable(tx), blockTag]);
    result.ethEstimateGas = { ok: true, gas };
  } catch (error) {
    result.ethEstimateGas = { ok: false, error: errorDetails(error) };
  }
  try {
    const returned = await provider.send("eth_call", [serializable(tx), blockTag]);
    result.ethCall = {
      ok: true,
      returnedBytes: ethers.getBytes(returned).length,
      returnDataHash: ethers.keccak256(returned)
    };
  } catch (error) {
    result.ethCall = { ok: false, error: errorDetails(error) };
  }
  return result;
}

async function main() {
  const provider = ethers.provider;
  const network = await provider.getNetwork();
  const artifactPath = path.join(
    process.cwd(), "artifacts/contracts/seasonal/SeasonManager.sol/SeasonManager.json"
  );
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode);
  const deployTx = await factory.getDeployTransaction(APPROVED_DEPLOYER);
  const initcodeBytes = ethers.getBytes(deployTx.data).length;
  const runtimeBytes = ethers.getBytes(artifact.deployedBytecode).length;

  const [latestNonce, pendingNonce, feeData, block] = await Promise.all([
    provider.getTransactionCount(APPROVED_DEPLOYER, "latest"),
    provider.getTransactionCount(APPROVED_DEPLOYER, "pending"),
    provider.getFeeData(),
    provider.getBlock("latest")
  ]);

  // HardhatEthersSigner._sendUncheckedTransaction estimates the original
  // ContractFactory request after adding only the signer address as "from".
  // Preserve null/undefined fields exactly instead of rebuilding the request.
  const hardhatSignerEquivalentTx = { ...deployTx, from: APPROVED_DEPLOYER };
  const baseTx = {
    from: APPROVED_DEPLOYER,
    data: deployTx.data,
    value: "0x0"
  };
  const nonceTx = { ...baseTx, nonce: pendingNonce };
  const probes = [
    await probe(provider, "exact ContractFactory request + signer from (unmodified fields)", hardhatSignerEquivalentTx),
    await probe(provider, "normalized request (from + initcode + value=0)", baseTx),
    await probe(provider, "normalized request with pending nonce", nonceTx)
  ];

  // The original failed estimate was logged at 2026-12-26T18:46:03Z.
  // Compare against the Sepolia block immediately before that timestamp and
  // the first block after it, using eth_* blockTag parameters (read-only).
  const failureTimestamp = 1798310763;
  const latestBlockNumber = await provider.getBlockNumber();
  const failurePredecessor = await findBlockAtOrBeforeTimestamp(
    provider, failureTimestamp, latestBlockNumber
  );
  const failureSuccessor = failurePredecessor
    ? await provider.getBlock(failurePredecessor.number + 1)
    : null;
  const historicalProbes = [];
  if (failurePredecessor) {
    historicalProbes.push(await historicalProbe(
      provider, hardhatSignerEquivalentTx,
      "0x" + failurePredecessor.number.toString(16),
      "block at/before original failure timestamp"
    ));
  }
  if (failureSuccessor) {
    historicalProbes.push(await historicalProbe(
      provider, hardhatSignerEquivalentTx,
      "0x" + failureSuccessor.number.toString(16),
      "first block after original failure timestamp"
    ));
  }

  if (feeData.gasPrice != null) {
    probes.push(await probe(provider, "pending nonce + legacy gasPrice", {
      ...nonceTx,
      gasPrice: feeData.gasPrice
    }));
  }
  if (feeData.maxFeePerGas != null && feeData.maxPriorityFeePerGas != null) {
    probes.push(await probe(provider, "pending nonce + EIP-1559 fee fields", {
      ...nonceTx,
      maxFeePerGas: feeData.maxFeePerGas,
      maxPriorityFeePerGas: feeData.maxPriorityFeePerGas
    }));
  }

  const report = {
    diagnostic: "SeasonManager constructor read-only transaction-shape diagnostic",
    timestamp: new Date().toISOString(),
    chainId: network.chainId.toString(),
    networkName: network.name,
    deployerFrom: APPROVED_DEPLOYER,
    contract: "SeasonManager",
    constructorArgs: [APPROVED_DEPLOYER],
    bytecode: {
      initcodeBytes,
      runtimeBytes,
      eip3860InitcodeLimitBytes: 49152,
      eip170RuntimeLimitBytes: 24576,
      exceedsEip3860InitcodeLimit: initcodeBytes > 49152,
      exceedsEip170RuntimeLimit: runtimeBytes > 24576
    },
    historicalFailureContext: {
      targetTimestamp: failureTimestamp,
      latestBlockNumber,
      predecessorBlock: failurePredecessor ? {
        number: failurePredecessor.number,
        timestamp: failurePredecessor.timestamp,
        hash: failurePredecessor.hash
      } : null,
      successorBlock: failureSuccessor ? {
        number: failureSuccessor.number,
        timestamp: failureSuccessor.timestamp,
        hash: failureSuccessor.hash
      } : null,
      probes: historicalProbes
    },
    chainState: {
      latestNonce,
      pendingNonce,
      latestBlockNumber: block ? block.number : null,
      latestBlockHash: block ? block.hash : null,
      latestBlockBaseFeePerGas: block && block.baseFeePerGas != null
        ? block.baseFeePerGas.toString() : null,
      feeData: serializable(feeData)
    },
    transactionSubmitted: false,
    signingKeyLoaded: false,
    probes
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  await provider.destroy?.();
}

main().catch(error => {
  console.error("Diagnostic could not complete:", errorDetails(error));
  process.exitCode = 1;
});
