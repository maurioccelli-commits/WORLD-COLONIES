"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { prepareRenderIndexerConfig } = require("./prepare-render-indexer-config");

const validReport = {
  deploymentMode: "world-chain-mainnet",
  chainId: 480,
  mockWldAddress: null,
  seasonManager: "0x1234567890123456789012345678901234567890",
  deploymentBlock: 123456,
  indexerFromBlock: 123456,
  seasonTokenCreationBlock: 123456,
  seasonTokenCreationTxHash: "0x" + "a".repeat(64)
};

test("prepares only the two Render indexer values from a verified Mainnet report", () => {
  assert.deepEqual(prepareRenderIndexerConfig(validReport), {
    SEASON_MANAGER_ADDRESS: validReport.seasonManager,
    DEPLOYMENT_BLOCK: "123456"
  });
});

test("rejects local fork simulation reports", () => {
  assert.throws(() => prepareRenderIndexerConfig({
    ...validReport,
    deploymentMode: "local-fork-simulation"
  }), /real World Chain Mainnet/);
});

test("rejects reports from another chain", () => {
  assert.throws(() => prepareRenderIndexerConfig({ ...validReport, chainId: 4801 }), /real World Chain Mainnet/);
});

test("rejects MockWLD reports", () => {
  assert.throws(() => prepareRenderIndexerConfig({
    ...validReport,
    mockWldAddress: "0x1234567890123456789012345678901234567890"
  }), /MockWLD/);
});

test("rejects inconsistent indexer start blocks", () => {
  assert.throws(() => prepareRenderIndexerConfig({
    ...validReport,
    indexerFromBlock: 123455
  }), /inconsistent or invalid/);
});

test("rejects invalid manager addresses and missing creation transaction hashes", () => {
  assert.throws(() => prepareRenderIndexerConfig({ ...validReport, seasonManager: "0x0" }), /SeasonManager address/);
  assert.throws(() => prepareRenderIndexerConfig({ ...validReport, seasonTokenCreationTxHash: "" }), /creation transaction hash/);
});
