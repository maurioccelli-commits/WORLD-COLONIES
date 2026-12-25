"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const workflow = fs.readFileSync(path.join(root, ".github/workflows/sepolia-integration.yml"), "utf8");
const deploy = fs.readFileSync(path.join(__dirname, "deploy.js"), "utf8");
const verifier = fs.readFileSync(path.join(__dirname, "verify-sepolia.js"), "utf8");
const finalizer = fs.readFileSync(path.join(__dirname, "finalize-season.js"), "utf8");

test("Sepolia workflow passes every required verifier address from the deployment report", () => {
  const required = [
    "SEASON_ID", "SEASON_MANAGER_ADDRESS", "PRIZE_VAULT_ADDRESS",
    "PLAYER_REGISTRY_ADDRESS", "ADMIN_ASSET_CONTROLLER_ADDRESS",
    "LAND_NFT_ADDRESS", "LAND_SALE_ADDRESS", "AVATAR_NFT_ADDRESS",
    "AVATAR_SALE_ADDRESS", "PRODUCTION_ENGINE_ADDRESS",
    "RANKING_ENGINE_ADDRESS", "COMBAT_ENGINE_ADDRESS",
    "LAND_PROGRESSION_ADDRESS", "SEASON_EVENT_ENGINE_ADDRESS",
    "EXPECTED_ADMIN_OWNER_ADDRESS", "EXPECTED_MOCK_WLD_ADDRESS"
  ];
  for (const key of required) {
    if (key === "SEASON_ID") {
      assert.match(verifier, /process\\.env\\.SEASON_ID\\b/, "verifier requires SEASON_ID");
    } else {
      assert.ok(
        verifier.includes('requiredAddress("' + key + '")') || verifier.includes("requiredAddress('" + key + "')"),
        "verifier requires " + key
      );
    }
    assert.match(workflow, new RegExp(key + ": data\\."), "workflow must populate " + key);
  }
});

test("initial Sepolia deployment creates and binds the season event engine", () => {
  assert.match(deploy, /deployContract\("SeasonEventEngine"/);
  assert.match(deploy, /manager\.setSeasonEventEngine\(seasonId, await eventEngine\.getAddress\(\)\)/);
  assert.match(deploy, /seasonEventEngine: await eventEngine\.getAddress\(\)/);
});

test("keeper refuses a mismatched production engine and requires the configured prize vault", () => {
  assert.match(finalizer, /token\.productionEngine\(\)/);
  assert.match(finalizer, /PRODUCTION_ENGINE_ADDRESS no coincide/);
  assert.match(finalizer, /PRIZE_VAULT_ADDRESS debe ser un contrato desplegado/);
  assert.match(finalizer, /prizeVault\.rankingEngineOf\(seasonId\)/);
  assert.match(finalizer, /BigInt\(scheduleLength\) !== 30n/);
});
