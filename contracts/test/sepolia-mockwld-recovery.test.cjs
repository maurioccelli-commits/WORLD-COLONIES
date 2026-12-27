"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

const helper = path.resolve(__dirname, "../diagnostics/apply-sepolia-mockwld-recovery.js");
const originalDeployFunction = `async function deployContract(name, args = []) {
  const Factory = await ethers.getContractFactory(name);
  const contract = await Factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}`;

const originalSeasonStart = '  const seasonStart = BigInt(latest.timestamp) + seasonDelay;';
const originalManagerBlock = `  const manager = await deployContract("SeasonManager", [deployer.address]);
  const seasonTx = await manager.createSeason("WORLD COLONIES Season 1", "WC-S1", seasonStart);
  await seasonTx.wait();
  // createSeason deploys the season-specific ERC-20 internally; keep its cost separate
  // from the reusable game contracts and their configuration transactions.
  const seasonTokenCreationTxHash = seasonTx.hash.toLowerCase();
  const seasonId = await manager.seasonCount();`;

const original = `  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }`;

function makeWorkspace(source) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wc-mockwld-guard-"));
  const target = path.join(root, "source/contracts/scripts/deploy.js");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, source);
  return { root, target };
}

test("applies the reuse guard to the exact pinned deployment block", () => {
  const { root, target } = makeWorkspace("before\n" + originalDeployFunction + "\n" + originalSeasonStart + "\n" + originalManagerBlock + "\n" + original + "\nafter\n");
  try {
    const result = spawnSync(process.execPath, [helper], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const updated = fs.readFileSync(target, "utf8");
    const syntaxCheck = spawnSync(process.execPath, ["--check", target], { encoding: "utf8" });
    assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr || syntaxCheck.stdout);
    assert.match(updated, /REUSE_EXISTING_MOCK_WLD/);
    assert.match(updated, /REUSE_EXISTING_SEASON_MANAGER/);
    assert.match(updated, /EXPECTED_EXISTING_SEASON_MANAGER_ADDRESS/);
    assert.match(updated, /RECOVERY_REUSED_SEASON_MANAGER/);
    assert.match(updated, /seasonTokenCreationTxHash = "0x79b1b8a3ffec010f592d397c7f726ca2c00a6d307186e9fbd4221b503b87c314"/);
    assert.ok(updated.includes("manager.owner()"));
    assert.ok(updated.includes("manager.seasonCount()"));
    assert.ok(updated.includes("manager.seasons(expectedSeasonId)"));
    assert.match(updated, /seasonStart = expectedStart/);
    assert.match(updated, /DEPLOY_STAGE_BEGIN/);
    assert.match(updated, /DEPLOY_STAGE_BROADCAST/);
    assert.match(updated, /DEPLOY_STAGE_CONFIRMED/);
    assert.match(updated, /DEPLOY_STAGE_FAILURE/);
    assert.match(updated, /function hasInvalidSeasonSelector/);
    assert.match(updated, /0xd40820c3/);
    assert.match(updated, /name === "RankingEngine"/);
    assert.match(updated, /const \[deploymentSigner\] = await ethers\.getSigners\(\)/);
    assert.match(updated, /from: deploymentSigner\.address/);
    assert.match(updated, /Factory\.getDeployTransaction\(\.\.\.args\)/);
    assert.match(updated, /ethers\.provider\.estimateGas/);
    assert.match(updated, /attempt < 6/);
    assert.match(updated, /RANKING_ENGINE_STALE_STATE_RETRY/);
    assert.match(updated, /seasonCount/);
    assert.match(updated, /BigInt\(endTime\) > BigInt\(startTime\)/);
    assert.match(updated, /const gasLimit = estimatedGas \* 125n \/ 100n/);
    assert.match(updated, /Factory\.deploy\(\.\.\.args, \{ gasLimit \}\)/);
    assert.match(updated, /stopped before broadcast/);
    assert.match(updated, /rpcCode/);
    assert.match(updated, /contract: name/);
    assert.match(updated, /EXPECTED_REUSED_MOCK_WLD_ADDRESS/);
    assert.match(updated, /provider\.getLogs/);
    assert.match(updated, /getLogsWithRetry/);
    assert.match(updated, /maxAttempts = 6/);
    assert.match(updated, /setTimeout\(resolve, 500\)/);
    assert.match(updated, /fromBlock \+= 10/);
    assert.match(updated, /fromBlock <= scanToBlock/);
    assert.match(updated, /MOCKWLD_SCAN_TO_BLOCK/);
    assert.match(updated, /String\(latestBlock\)/);
    assert.match(updated, /verifiedHistoryThroughBlock = 38889652/);
    assert.match(updated, /MOCKWLD_SCAN_FROM_BLOCK \|\| String\(verifiedHistoryThroughBlock \+ 1\)/);
    assert.doesNotMatch(updated, /38881000/);
    assert.match(updated, /scanFromBlock !== verifiedHistoryThroughBlock \+ 1/);
    assert.match(updated, /incremental MockWLD mint-history scan range/);
    assert.match(updated, /Unexpected MockWLD mint event found after the previously verified history checkpoint/);
    assert.match(updated, /mintEventCount !== 0/);
    assert.doesNotMatch(updated, /existingMock\.queryFilter/);
    assert.match(updated, /existingMock\.totalSupply\(\)/);
    assert.match(updated, /existingMock\.balanceOf\(deployer\.address\)/);
    assert.match(updated, /No new token will be created/);
    assert.equal((updated.match(/reuseExistingMockWld/g) || []).length, 2);
    assert.match(updated, /const mock = await deployContract\("MockWLD"\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refuses ambiguous source and leaves it unchanged", () => {
  const source = originalDeployFunction + "\n" + originalSeasonStart + "\n" + originalManagerBlock + "\n" + original + "\n" + original;
  const { root, target } = makeWorkspace(source);
  try {
    const result = spawnSync(process.execPath, [helper], { cwd: root, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /MockWLD=2/);
    assert.equal(fs.readFileSync(target, "utf8"), source);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
