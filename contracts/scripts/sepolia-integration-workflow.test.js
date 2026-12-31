"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const workflow = fs.readFileSync(path.join(root, ".github/workflows/sepolia-integration.yml"), "utf8");
const deploy = fs.readFileSync(path.join(__dirname, "deploy.js"), "utf8");
const moduleSetup = fs.readFileSync(path.join(__dirname, "deploy-season-modules.js"), "utf8");
const verifier = fs.readFileSync(path.join(__dirname, "verify-sepolia.js"), "utf8");
const finalizer = fs.readFileSync(path.join(__dirname, "finalize-season.js"), "utf8");
const keeperWorkflow = fs.readFileSync(path.join(root, ".github/workflows/season-finalizer.yml"), "utf8");
const merkleFinalizer = fs.readFileSync(path.join(__dirname, "finalize-merkle-season.js"), "utf8");
const merkleWorkerWorkflow = fs.readFileSync(path.join(root, ".github/workflows/merkle-season-finalizer.yml"), "utf8");
const merkleVault = fs.readFileSync(path.join(__dirname, "../contracts/seasonal/MerklePrizeVault.sol"), "utf8");

test("Sepolia workflow passes every required verifier address from the deployment report", () => {
  const required = [
    "SEASON_ID", "SEASON_MANAGER_ADDRESS", "PRIZE_VAULT_ADDRESS",
    "PLAYER_REGISTRY_ADDRESS", "ADMIN_ASSET_CONTROLLER_ADDRESS",
    "LAND_NFT_ADDRESS", "LAND_SALE_ADDRESS", "AVATAR_NFT_ADDRESS",
    "AVATAR_SALE_ADDRESS", "PRODUCTION_ENGINE_ADDRESS",
    "RANKING_ENGINE_ADDRESS", "COMBAT_ENGINE_ADDRESS",
    "LAND_PROGRESSION_ADDRESS", "SEASON_EVENT_ENGINE_ADDRESS",
    "EXPECTED_ADMIN_OWNER_ADDRESS", "EXPECTED_WLD_TOKEN_ADDRESS"
  ];
  for (const key of required) {
    if (key === "SEASON_ID") {
      assert.ok(verifier.includes("process.env.SEASON_ID"), "verifier requires SEASON_ID");
    } else {
      assert.ok(
        verifier.includes('requiredAddress("' + key + '")') || verifier.includes("requiredAddress('" + key + "')"),
        "verifier requires " + key
      );
    }
    assert.ok(workflow.includes(key + ": data."), "workflow must populate " + key);
  }
});

test("season module setup accepts only the approved consumables revenue split", () => {
  assert.match(moduleSetup, /const approved = \[7250, 1250, 1000, 500\]/);
  assert.match(moduleSetup, /values\.some\(\(value, index\) => value !== approved\[index\]\)/);
  assert.match(moduleSetup, /approved 72\.5\/12\.5\/10\/5 distribution/);
});

test("initial deployment validates explicit EOA, Safe or Smart Account owner type before transferring ownership", () => {
  assert.match(deploy, /validateAdminOwner/);
  assert.match(deploy, /ADMIN_OWNER_TYPE/);
  assert.match(deploy, /ownerType: adminOwnerType/);
  assert.match(deploy, /chainId === 480 && !process\.env\.ADMIN_OWNER_TYPE/);
});

test("World Chain Mainnet deployment is guarded while every season keeps configurable duration, presale and prices", () => {
  assert.match(deploy, /ALLOW_WORLDCHAIN_MAINNET_DEPLOYMENT !== "YES"/);
  assert.match(deploy, /WORLDCHAIN_MAINNET_DEPLOYMENT_CONFIRMATION !== "WORLD-COLONIES-REAL-SEASON"/);
  assert.match(deploy, /Refusing to deploy MockWLD on World Chain Mainnet/);
  assert.match(deploy, /LAND_PRESALE_DURATION_SECONDS/);
  assert.match(deploy, /SEASON_DURATION_DAYS/);
  assert.doesNotMatch(deploy, /seasonDurationDays !== 3n|seasonDelay < 262800n/);
  assert.match(moduleSetup, /chainId === 480/);
  assert.match(moduleSetup, /DEPLOY_SEASON_LIQUIDITY_MANAGER !== "true"/);
  assert.match(moduleSetup, /landPresaleDurationOf\(seasonId\)/);
  assert.match(moduleSetup, /requiredLeadTime/);
  assert.match(moduleSetup, /landPriceOf\(seasonId\)/);
  assert.match(moduleSetup, /avatarPriceOf\(seasonId\)/);
  assert.match(moduleSetup, /shieldPriceOf\(seasonId\)/);
  assert.match(moduleSetup, /attackBoostPriceOf\(seasonId\)/);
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

test("future season setup deploys fresh per-season NFT collections, sales and controller and prevents duplicates", () => {
  assert.ok(moduleSetup.includes("PLAYER_REGISTRY_ADDRESS"));
  assert.ok(moduleSetup.includes("controllerAvatar"));
  assert.ok(moduleSetup.includes("controllerRegistry"));
  assert.ok(moduleSetup.includes("landRegistry"));
  assert.ok(moduleSetup.includes("avatarRegistry"));
  assert.ok(moduleSetup.includes("currentProduction !== ethers.ZeroAddress"));
  assert.ok(moduleSetup.includes('deploy("SeasonalLandNFT"'));
  assert.ok(moduleSetup.includes('deploy("CombatAvatarNFT"'));
  assert.ok(moduleSetup.includes('deploy("AdminAssetController"'));
  assert.ok(moduleSetup.includes("configureSeasonIdentity(seasonId)"));
  assert.ok(moduleSetup.includes("registeredLandNFT !== ethers.ZeroAddress"));
  assert.ok(moduleSetup.includes("registeredAvatarNFT !== ethers.ZeroAddress"));
  assert.ok(moduleSetup.includes("existingEventEngine"));
});

test("scheduled keepers require an explicit provider transaction gas cap", () => {
  assert.ok(keeperWorkflow.includes("WORLDCHAIN_SEPOLIA_MAX_TX_GAS"));
  assert.ok(keeperWorkflow.includes('test "$MAX_TX_GAS" -gt 0'));
  assert.ok(merkleWorkerWorkflow.includes("WORLDCHAIN_MAX_TX_GAS"));
  assert.ok(merkleWorkerWorkflow.includes("WORLDCHAIN_SEPOLIA_MAX_TX_GAS"));
  assert.ok(merkleWorkerWorkflow.includes("MAX_TX_GAS:"));
});

test("scheduled keeper is main-only and disabled without explicit confirmation", () => {
  assert.ok(keeperWorkflow.includes("if: github.ref == 'refs/heads/main'"));
  assert.ok(keeperWorkflow.includes("CONFIRM_SEASON_FINALIZATION: ${{ secrets.CONFIRM_SEASON_FINALIZATION }}"));
  assert.ok(keeperWorkflow.includes('cron: "*/5 * * * *"'));
  assert.ok(finalizer.includes('process.env.CONFIRM_SEASON_FINALIZATION !== "YES"'));
  assert.ok(finalizer.includes("chainId) !== 4801"));
});

test("Merkle worker scans configured seasons and has only revocable per-season root publication authority", () => {
  assert.match(merkleFinalizer, /seasonCount\(\)/);
  assert.match(merkleFinalizer, /productionEngineForSeason\(seasonId\)/);
  assert.match(merkleFinalizer, /prizeVaultForSeason\(seasonId\)/);
  assert.match(merkleFinalizer, /authorizedFinalizers\(seasonId,\s*operator\.address\)/);
  assert.match(merkleFinalizer, /publishMerkleRoot\(/);
  assert.doesNotMatch(merkleFinalizer, /ROOT_REVIEW_PERIOD|ReviewPeriodActive|(?:vault|prizeVault)\.finalizeSeason\(/);
  assert.match(merkleVault, /setAuthorizedFinalizer\(uint256 seasonId, address finalizer, bool authorized\)/);
  assert.match(merkleVault, /cancelMerkleRoot\(uint256 seasonId\)/);
  assert.match(merkleVault, /authorizedFinalizers\[seasonId\]\[msg\.sender\]/);
  assert.match(merkleWorkerWorkflow, /vars\.ENABLE_MERKLE_FINALIZER == 'YES'/);
  assert.match(merkleWorkerWorkflow, /MERKLE_FINALIZER_PRIVATE_KEY/);
  assert.match(merkleWorkerWorkflow, /MERKLE_FINALIZER_NETWORK/);
  assert.doesNotMatch(merkleWorkerWorkflow, /PRODUCTION_ENGINE_ADDRESS|PRIZE_VAULT_ADDRESS/);
});
