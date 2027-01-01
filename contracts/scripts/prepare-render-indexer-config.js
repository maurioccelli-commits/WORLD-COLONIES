"use strict";

const fs = require("node:fs");
const path = require("node:path");

function prepareRenderIndexerConfig(report) {
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    throw new Error("Deployment report must be a JSON object.");
  }
  if (report.deploymentMode !== "world-chain-mainnet" || Number(report.chainId) !== 480) {
    throw new Error("Refusing to prepare Render configuration from anything other than a real World Chain Mainnet deployment report.");
  }
  if (report.mockWldAddress) {
    throw new Error("Refusing a deployment report that uses MockWLD.");
  }
  const manager = report.seasonManager;
  if (typeof manager !== "string" || !/^0x[a-fA-F0-9]{40}$/.test(manager) || /^0x0{40}$/i.test(manager)) {
    throw new Error("Deployment report has no valid non-zero SeasonManager address.");
  }
  const block = report.deploymentBlock;
  if (!Number.isSafeInteger(block) || block < 0 ||
      report.indexerFromBlock !== block ||
      report.seasonTokenCreationBlock !== block) {
    throw new Error("Deployment report has inconsistent or invalid indexer starting blocks.");
  }
  if (typeof report.seasonTokenCreationTxHash !== "string" ||
      !/^0x[a-fA-F0-9]{64}$/.test(report.seasonTokenCreationTxHash)) {
    throw new Error("Deployment report is missing the season-token creation transaction hash.");
  }
  return {
    SEASON_MANAGER_ADDRESS: manager,
    DEPLOYMENT_BLOCK: String(block)
  };
}

function main() {
  const reportPath = process.argv[2];
  if (!reportPath) {
    throw new Error("Usage: node scripts/prepare-render-indexer-config.js <deployment-report.json>");
  }
  const resolvedPath = path.resolve(process.cwd(), reportPath);
  const report = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
  const config = prepareRenderIndexerConfig(report);
  process.stdout.write(JSON.stringify(config, null, 2) + "\n");
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { prepareRenderIndexerConfig };
