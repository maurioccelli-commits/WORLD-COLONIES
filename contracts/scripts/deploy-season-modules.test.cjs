"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const script = read("scripts/deploy-season-modules.js");
const deploymentRunner = read("scripts/deploy.js");
const seasonManager = read("contracts/seasonal/SeasonManager.sol");
const liquidityManager = read("contracts/seasonal/SeasonLiquidityManager.sol");
const liquidityHook = read("contracts/seasonal/SeasonLiquidityHook.sol");
const production = read("contracts/seasonal/ProductionEngine.sol");

test("season preparation uses the actual SeasonManager presale getter", () => {
  assert.match(seasonManager, /mapping\(uint256 => uint64\) public landPresaleDuration;/);
  assert.match(script, /manager\.landPresaleDuration\(seasonId\)/);
  assert.doesNotMatch(script, /landPresaleDurationOf/);
});

test("season preparation uses the current liquidity manager ABI and constructor", () => {
  assert.match(liquidityManager, /function setSaleModule\(address module, bool authorized\)/);
  assert.match(liquidityManager, /function setSeasonFinalizer\(address finalizer\)/);
  assert.doesNotMatch(script, /setParcelSale/);
  assert.match(script, /adminOwnerAddress, wldAddress, managerAddress, seasonId,[\s\S]*?poolManagerAddress, positionManagerAddress, permit2Address,[\s\S]*?await liquidityHook\.getAddress\(\), lowerTick, upperTick/);
  assert.match(liquidityManager, /new SeasonLiquidityFeeSettler\(poolManager_, wld_, seasonTokenAddress, liquidityHook_, address\(this\)\)/);
});

test("all three commercial modules and the exact production snapshot are wired", () => {
  for (const setter of ["landSale.setLiquidityTreasury", "avatarSale.setLiquidityTreasury", "consumables.setLiquidityTreasury"]) {
    assert.ok(script.includes(setter), "missing " + setter);
  }
  for (const module of ["landSaleAddress", "avatarSaleAddress", "consumablesAddress"]) {
    assert.ok(script.includes("setSaleModule(" + module + ", true)"), "missing sale authorization for " + module);
  }
  assert.match(script, /setSeasonFinalizer\(productionAddress\)/);
  assert.match(script, /production\.setLiquidityManager\(liquidityTreasuryAddress\)/);
  assert.match(production, /function setLiquidityManager\(address manager_\)/);
  assert.match(production, /liquidityManager\.finalizeSeasonSales\(\)/);
});

test("authorizes liquidity sale modules before forwarding any accrued sales", () => {
  const safeBlock = script.slice(script.indexOf('if (liquidityTreasuryAddress) {', script.indexOf('createSafeTransaction(consumablesAddress')), script.indexOf('if (ownerIsSafe)'));
  assert.ok(safeBlock.indexOf('"setSaleModule"') < safeBlock.indexOf('"setLiquidityTreasury"'));
  const executionBlock = script.slice(script.indexOf('if (liquidityTreasuryAddress) {', script.indexOf('await (await manager.setSeasonClosureModules')), script.indexOf('const [landAuthorized'));
  assert.ok(executionBlock.indexOf('liquidityManager.setSaleModule') < executionBlock.indexOf('landSale.setLiquidityTreasury'));
  assert.ok(executionBlock.indexOf('liquidityManager.setSaleModule') < executionBlock.indexOf('avatarSale.setLiquidityTreasury'));
  assert.ok(executionBlock.indexOf('liquidityManager.setSaleModule') < executionBlock.indexOf('consumables.setLiquidityTreasury'));
});

test("season token reserve remains in Development Treasury and pool seeding remains opt-in", () => {
  assert.match(script, /parseEther\("20000000"\)/);
  assert.match(script, /configureLiquidityTreasury\(seasonId, developmentTreasury, seasonalLiquidityReserve\)/);
  assert.match(script, /balanceOf\(developmentTreasury\)/);
  assert.match(deploymentRunner, /configureLiquidityTreasury\([\s\S]*?seasonId,[\s\S]*?developmentTreasury,[\s\S]*?seasonalLiquidityReserve/);
  assert.match(deploymentRunner, /setSeasonLiquidityManager\(seasonId, liquidityTreasuryAddress\)/);
  assert.match(seasonManager, /seasonToken\.configureLiquidityManager\(liquidityManager\)/);
  assert.match(liquidityManager, /reserve\.availableLiquidityReserve\(\)/);
  assert.match(liquidityManager, /reserve\.releaseLiquidityReserve\(drawAmount\)/);
  assert.match(script, /initialPoolSeedStatus/);
  assert.doesNotMatch(script, /\.seedPool\(/);
});

test("CREATE2 hook address flags match the enabled hook callbacks", () => {
  assert.match(script, /requiredFlags = 0x3550n/);
  const enabled = [
    "beforeInitialize", "afterInitialize", "afterAddLiquidity",
    "afterRemoveLiquidity", "afterSwap", "afterDonate"
  ];
  for (const callback of enabled) assert.match(liquidityHook, new RegExp("permissions\\." + callback + " = true"));
});

test("season deployment can be orchestrated in-process without executing on import", () => {
  assert.match(script, /async function main\(\{ operator: operatorOverride \} = \{\}\)/);
  assert.match(script, /if \(require\.main === module\)/);
  assert.match(script, /module\.exports = \{ main \}/);
  assert.match(script, /return deploymentSummary/);
});

test("World Chain fork simulation creates and verifies a non-overlapping second season", () => {
  assert.match(deploymentRunner, /RUN_SECOND_SEASON_E2E === "true"/);
  assert.match(deploymentRunner, /hardhat_impersonateAccount/);
  assert.match(deploymentRunner, /firstSeasonState\.endTime/);
  assert.match(deploymentRunner, /deploySeasonModules\(\{ operator: adminSigner \}\)/);
  assert.match(deploymentRunner, /secondSeasonE2E/);
  assert.match(deploymentRunner, /wldTransferredToLiquidityManager: "0"/);
});
