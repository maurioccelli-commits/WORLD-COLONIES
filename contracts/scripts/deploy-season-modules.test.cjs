"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const script = read("scripts/deploy-season-modules.js");
const seasonManager = read("contracts/seasonal/SeasonManager.sol");
const liquidityManager = read("contracts/seasonal/SeasonLiquidityManager.sol");
const liquidityHook = read("contracts/seasonal/SeasonLiquidityHook.sol");
const production = read("contracts/seasonal/ProductionEngine.sol");

test("season preparation uses the actual SeasonManager presale getter", () => {
  assert.match(seasonManager, /mapping\\(uint256 => uint64\\) public landPresaleDuration;/);
  assert.match(script, /manager\\.landPresaleDuration\\(seasonId\\)/);
  assert.doesNotMatch(script, /landPresaleDurationOf/);
});

test("season preparation uses the current liquidity manager ABI and constructor", () => {
  assert.match(liquidityManager, /function setSaleModule\\(address module, bool authorized\\)/);
  assert.match(liquidityManager, /function setSeasonFinalizer\\(address finalizer\\)/);
  assert.doesNotMatch(script, /setParcelSale/);
  assert.match(script, /adminOwnerAddress, wldAddress, managerAddress, seasonId,[\\s\\S]*?poolManagerAddress, positionManagerAddress, permit2Address,[\\s\\S]*?await liquidityHook\\.getAddress\\(\\), lowerTick, upperTick/);
  assert.match(liquidityManager, /new SeasonLiquidityFeeSettler\\(poolManager_, wld_, seasonTokenAddress, liquidityHook_, address\\(this\\)\\)/);
});

test("all three commercial modules and the exact production snapshot are wired", () => {
  for (const setter of ["landSale.setLiquidityTreasury", "avatarSale.setLiquidityTreasury", "consumables.setLiquidityTreasury"]) {
    assert.ok(script.includes(setter), "missing " + setter);
  }
  for (const module of ["landSaleAddress", "avatarSaleAddress", "consumablesAddress"]) {
    assert.ok(script.includes("setSaleModule(" + module + ", true)"), "missing sale authorization for " + module);
  }
  assert.match(script, /setSeasonFinalizer\\(productionAddress\\)/);
  assert.match(script, /production\\.setLiquidityManager\\(liquidityTreasuryAddress\\)/);
  assert.match(production, /function setLiquidityManager\\(address manager_\\)/);
  assert.match(production, /liquidityManager\\.finalizeSeasonSales\\(\\)/);
});

test("season token reserve is separate and pool seeding remains opt-in", () => {
  assert.match(script, /parseEther\\("20000000"\\)/);
  assert.match(script, /initialPoolSeedStatus/);
  assert.doesNotMatch(script, /\\.seedPool\\(/);
});

test("CREATE2 hook address flags match the enabled hook callbacks", () => {
  assert.match(script, /requiredFlags = 0x3550n/);
  const enabled = [
    "beforeInitialize", "afterInitialize", "afterAddLiquidity",
    "afterRemoveLiquidity", "afterSwap", "afterDonate"
  ];
  for (const callback of enabled) assert.match(liquidityHook, new RegExp("permissions\\." + callback + " = true"));
});
