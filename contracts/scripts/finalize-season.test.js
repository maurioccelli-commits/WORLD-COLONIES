"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "finalize-season.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));

test("season finalizer is restricted to World Chain Sepolia and requires explicit approval", () => {
  assert.match(source, /chainId\) !== 4801/);
  assert.match(source, /CONFIRM_SEASON_FINALIZATION !== "YES"/);
});

test("ranking finalizer ABI exposes the finalize entry point used by the keeper", () => {
  assert.match(source, /"function finalize\(\)"/);
  assert.match(source, /ranking\.finalize\(\)/);
  assert.match(source, /continueFinalization\(100\)/);
});

test("production, ranking and prize settlement run in dependency order", () => {
  assert.ok(source.indexOf("production.finalizeSeason") < source.indexOf("ranking.finalize()"));
  assert.ok(source.indexOf("ranking.finalize()") < source.indexOf("prizeVault.finalizeSeason"));
  assert.match(source, /productionFinalized\(\)/);
  assert.match(source, /ranking\.finalized\(\)/);
  assert.match(source, /seasonFinalized\(seasonId\)/);
});

test("keeper checks season ownership, module links and prize schedule before transactions", () => {
  assert.match(source, /productionManager\.toLowerCase\(\) !== managerAddress\.toLowerCase\(\)/);
  assert.match(source, /rankingManager\.toLowerCase\(\) !== managerAddress\.toLowerCase\(\)/);
  assert.match(source, /vaultRanking\.toLowerCase\(\) !== rankingAddress\.toLowerCase\(\)/);
  assert.match(source, /rankingConfig\.maxWinners\(\)/);
  assert.match(source, /BigInt\(scheduleLength\) !== BigInt\(maxWinners\)/);
  assert.doesNotMatch(source, /BigInt\(scheduleLength\) !== 30n/);
  assert.match(source, /isModuleOperational\(seasonId, 2\)/);
  assert.match(source, /isModuleOperational\(seasonId, 5\)/);
  assert.match(source, /isModuleOperational\(seasonId, 6\)/);
});

test("package exposes the season finalizer test", () => {
  assert.equal(pkg.scripts["test:season-finalizer"], "node --test scripts/finalize-season.test.js");
});
