const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");
const { ethers } = hre;

const APPROVED_DEPLOYER = "0xB893c1812872C9fAae545c58212b26b5929B96f8";
const REPORT_PATH = process.env.DIAGNOSTIC_REPORT_PATH ||
  path.join(process.cwd(), "seasonmanager-diagnostic-report.json");

function errorDetails(error) {
  const result = {};
  for (const key of ["name", "code", "shortMessage", "message", "reason", "data", "transaction", "info", "error"]) {
    if (error && error[key] !== undefined) {
      try { result[key] = JSON.parse(JSON.stringify(error[key], (_, value) =>
        typeof value === "bigint" ? value.toString() : value
      )); } catch { result[key] = String(error[key]); }
    }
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
  const report = {
    diagnostic: "SeasonManager constructor read-only diagnostic",
    timestamp: new Date().toISOString(),
    chainId: network.chainId.toString(),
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
    transactionSubmitted: false,
    methods: {}
  };

  const tx = {
    from: APPROVED_DEPLOYER,
    data: deployTx.data,
    value: "0x0"
  };

  try {
    const estimate = await provider.estimateGas(tx);
    report.methods.ethEstimateGas = { ok: true, gas: estimate.toString() };
  } catch (error) {
    report.methods.ethEstimateGas = { ok: false, error: errorDetails(error) };
  }

  try {
    const result = await provider.call(tx);
    report.methods.ethCall = {
      ok: true,
      returnedBytes: ethers.getBytes(result).length,
      returnData: result
    };
  } catch (error) {
    report.methods.ethCall = { ok: false, error: errorDetails(error) };
  }

  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  await provider.destroy?.();
}

main().catch(error => {
  console.error("Diagnostic could not complete:", errorDetails(error));
  process.exitCode = 1;
});
