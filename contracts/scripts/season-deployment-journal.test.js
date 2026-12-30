"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openDeploymentJournal } = require("./season-deployment-journal");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "world-colonies-journal-"));
  const filePath = path.join(dir, "season.json");
  const state = { chainId: 4801, seasonId: 9, manager: "0x0000000000000000000000000000000000000001", adminOwner: "0x0000000000000000000000000000000000000002" };
  return { dir, filePath, state, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("journal persists deployment identity and per-step state atomically", async () => {
  const f = fixture();
  const provider = { getCode: async () => "0x" };
  const signer = { address: f.state.adminOwner };
  const journal = await openDeploymentJournal({ ...f.state, ethers: {}, provider, signer, filePath: f.filePath });
  journal.recordStep("manager:setModule", { status: "confirmed", txHash: "0xabc" });
  const saved = JSON.parse(fs.readFileSync(f.filePath, "utf8"));
  assert.equal(saved.identity.chainId, "4801");
  assert.equal(saved.steps["manager:setModule"].status, "confirmed");
  journal.close();
  f.cleanup();
});

test("journal refuses to resume under a different season identity", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  first.close();
  await assert.rejects(() => openDeploymentJournal({ ...args, seasonId: 10 }), /identidad del journal no coincide/);
  f.cleanup();
});

test("journal prevents concurrent use", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  await assert.rejects(() => openDeploymentJournal(args), /otro proceso utilizando el journal/);
  first.close();
  f.cleanup();
});

test("journal can be reopened after a clean close", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  first.close();
  const second = await openDeploymentJournal(args);
  assert.equal(second.snapshot().identity.seasonId, "9");
  second.close();
  f.cleanup();
});


function deploymentMocks(options = {}) {
  const deployed = new Set();
  const broadcasts = [];
  const ethers = {
    keccak256: value => value === "0x1234" ? "0xinitcode" : value === "0x5678" ? "0xother-initcode" : "0xtransaction",
    getCreateAddress: ({ from, nonce }) => "0x00000000000000000000000000000000000000" + String(nonce).padStart(2, "0"),
    getContractFactory: async () => ({
      getDeployTransaction: async (...args) => ({ data: args[0] === "different" ? "0x5678" : "0x1234" }),
      attach: address => ({ address, connect() { return this; } })
    })
  };
  const address = ethers.getCreateAddress({ from: "0x0000000000000000000000000000000000000002", nonce: 7 });
  const provider = {
    getCode: async target => deployed.has(target.toLowerCase()) ? "0x6000" : "0x",
    getTransactionCount: async () => 7,
    broadcastTransaction: async raw => {
      broadcasts.push(raw);
      if (options.broadcastError) throw new Error(options.broadcastError);
      deployed.add(address.toLowerCase());
      return { hash: "0xtransaction", wait: async () => ({ status: 1, blockNumber: 22 }) };
    },
    waitForTransaction: async () => {
      deployed.add(address.toLowerCase());
      return { status: 1, blockNumber: 22 };
    }
  };
  const signer = {
    address: "0x0000000000000000000000000000000000000002",
    getNonce: async () => 7,
    populateTransaction: async tx => ({ ...tx, chainId: 4801, gasLimit: 500000 }),
    signTransaction: async () => "0xsigned"
  };
  return { ethers, provider, signer, address, broadcasts, deployed };
}

test("deployment journal saves the signed transaction before broadcast and reuses deployed code", async () => {
  const f = fixture();
  const mocks = deploymentMocks();
  const args = { ...f.state, ...mocks, chainId: 4801, filePath: f.filePath };
  const journal = await openDeploymentJournal(args);
  const contract = await journal.deploy("SeasonalLandNFT", ["constructor"]);
  assert.equal(contract.address, mocks.address);
  assert.deepEqual(mocks.broadcasts, ["0xsigned"]);
  const saved = JSON.parse(fs.readFileSync(f.filePath, "utf8"));
  assert.equal(saved.deployments.SeasonalLandNFT.status, "deployed");
  assert.equal(saved.deployments.SeasonalLandNFT.rawTransaction, "0xsigned");
  journal.close();
  const resumed = await openDeploymentJournal(args);
  const reused = await resumed.deploy("SeasonalLandNFT", ["constructor"]);
  assert.equal(reused.address, mocks.address);
  assert.equal(mocks.broadcasts.length, 1);
  resumed.close();
  f.cleanup();
});

test("deployment journal retries the exact signed transaction after a broadcast interruption", async () => {
  const f = fixture();
  const firstMocks = deploymentMocks({ broadcastError: "temporary RPC interruption" });
  const args = { ...f.state, ...firstMocks, chainId: 4801, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  await assert.rejects(() => first.deploy("SeasonalLandNFT", ["constructor"]), /temporary RPC interruption/);
  first.close();
  const secondMocks = deploymentMocks({ broadcastError: "already known" });
  const resumed = await openDeploymentJournal({ ...args, ...secondMocks });
  const contract = await resumed.deploy("SeasonalLandNFT", ["constructor"]);
  assert.equal(contract.address, secondMocks.address);
  assert.deepEqual(secondMocks.broadcasts, ["0xsigned"]);
  resumed.close();
  f.cleanup();
});

const deploySource = fs.readFileSync(path.join(__dirname, "deploy-season-modules.js"), "utf8");

test("season module deployment uses journaled signed deployments and guards NFT setup on resume", () => {
  assert.match(deploySource, /openDeploymentJournal/);
  assert.match(deploySource, /deploymentJournal\.deploy\(name, args\)/);
  assert.match(deploySource, /new ethers\.Wallet\(process\.env\.DEPLOYER_PRIVATE_KEY/);
  assert.match(deploySource, /seasonIdentityConfigured\(\)/);
  assert.match(deploySource, /currentLandSale/);
  assert.match(deploySource, /recordStep\("admin-wiring", \{ status: ownerIsSafe \? "safe-batch-pending" : "started" \}\)/);
  assert.match(deploySource, /recordStep\("admin-wiring", \{ status: "completed" \}\)/);
  assert.doesNotMatch(deploySource, /factory\.deploy\(\.\.\.args\)/);
});

test("journal refuses a different deployer wallet", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  first.close();
  await assert.rejects(
    () => openDeploymentJournal({ ...args, signer: { address: "0x0000000000000000000000000000000000000003" } }),
    /identidad del journal no coincide/
  );
  f.cleanup();
});

test("journal refuses changed constructor arguments", async () => {
  const f = fixture();
  const mocks = deploymentMocks({ broadcastError: "temporary RPC interruption" });
  const args = { ...f.state, ...mocks, chainId: 4801, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  await assert.rejects(() => first.deploy("SeasonalLandNFT", ["constructor"]), /temporary RPC interruption/);
  first.close();
  const resumed = await openDeploymentJournal(args);
  await assert.rejects(() => resumed.deploy("SeasonalLandNFT", ["different"]), /argumentos\/código no coinciden/);
  assert.equal(mocks.broadcasts.length, 1);
  resumed.close();
  f.cleanup();
});

test("journal stops if the deployment nonce was consumed without code at the predicted address", async () => {
  const f = fixture();
  const mocks = deploymentMocks({ broadcastError: "temporary RPC interruption" });
  const args = { ...f.state, ...mocks, chainId: 4801, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  await assert.rejects(() => first.deploy("SeasonalLandNFT", ["constructor"]), /temporary RPC interruption/);
  first.close();
  mocks.provider.getTransactionCount = async () => 8;
  const resumed = await openDeploymentJournal(args);
  await assert.rejects(() => resumed.deploy("SeasonalLandNFT", ["constructor"]), /nonce ya fue consumido/);
  assert.equal(mocks.broadcasts.length, 1);
  resumed.close();
  f.cleanup();
});
