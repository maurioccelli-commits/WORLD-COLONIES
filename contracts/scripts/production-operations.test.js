"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const deploy = fs.readFileSync(path.join(__dirname, "deploy.js"), "utf8");
const moduleSetup = fs.readFileSync(path.join(__dirname, "deploy-season-modules.js"), "utf8");
const finalizer = fs.readFileSync(path.join(__dirname, "finalize-season.js"), "utf8");
const productionVerifier = fs.readFileSync(path.join(__dirname, "verify-mainnet.js"), "utf8");
const hardhatConfig = fs.readFileSync(path.join(root, "contracts/hardhat.config.js"), "utf8");
const createSeason = fs.readFileSync(path.join(__dirname, "create-season.js"), "utf8");
const keeperWorkflow = fs.readFileSync(path.join(root, ".github/workflows/season-finalizer.yml"), "utf8");
const lifecycleKeeper = fs.readFileSync(path.join(__dirname, "season-lifecycle-keeper.js"), "utf8");
const lifecycleWorkflow = fs.readFileSync(path.join(root, ".github/workflows/season-lifecycle-keeper.yml"), "utf8");
const gasReserveKeeperWorkflow = fs.readFileSync(path.join(root, ".github/workflows/gas-reserve-keeper.yml"), "utf8");
const merkleFinalizer = fs.readFileSync(path.join(__dirname, "finalize-merkle-season.js"), "utf8");
const merkleWorkerWorkflow = fs.readFileSync(path.join(root, ".github/workflows/merkle-season-finalizer.yml"), "utf8");
const merkleAuditor = fs.readFileSync(path.join(__dirname, "audit-merkle-season.js"), "utf8");
const merkleAuditorWorkflow = fs.readFileSync(path.join(root, ".github/workflows/merkle-season-auditor.yml"), "utf8");
const merkleVault = fs.readFileSync(path.join(__dirname, "../contracts/seasonal/MerklePrizeVault.sol"), "utf8");
const seasonBenchmark = fs.readFileSync(path.join(__dirname, "benchmark-season.js"), "utf8");
const liquidityManager = fs.readFileSync(path.join(__dirname, "../contracts/seasonal/SeasonLiquidityManager.sol"), "utf8");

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

test("production deployment creates and binds the season event engine", () => {
  assert.match(deploy, /deployContract\("SeasonEventEngine"/);
  assert.match(deploy, /manager\.setSeasonEventEngine\(seasonId, await eventEngine\.getAddress\(\)\)/);
  assert.match(deploy, /seasonEventEngine: await eventEngine\.getAddress\(\)/);
});

test("Mainnet verifier targets MerklePrizeVault and does not require RankingEngine",()=>{
 const verifier=fs.readFileSync(path.join(__dirname,"verify-mainnet.js"),"utf8");
 assert.match(verifier,/getContractAt\("MerklePrizeVault"/);
 assert.doesNotMatch(verifier,/getContractAt\("PrizeVault"/);
 assert.doesNotMatch(verifier,/requiredAddress\("RANKING_ENGINE_ADDRESS"\)|rankingEngineOf|prizeScheduleLength|scheduleConfigured/);
 assert.match(verifier,/PRIZE_CLAIM_WINDOW/);
 assert.match(verifier,/optional RankingEngine/);
});

test("manual recovery keeper validates the Merkle vault but never launches prize claims", () => {
  assert.match(finalizer, /token\.productionEngine\(\)/);
  assert.match(finalizer, /PRODUCTION_ENGINE_ADDRESS no coincide/);
  assert.match(finalizer, /PRIZE_VAULT_ADDRESS debe ser un contrato desplegado/);
  assert.match(finalizer, /prizeVault\.seasonManager\(\)/);
  assert.doesNotMatch(finalizer, /rankingEngineOf|scheduleConfigured|prizeScheduleLength/);
  assert.doesNotMatch(finalizer, /prizeVault\.finalizeSeason\(/);
  assert.match(finalizer, /lanzamiento manual de claims/);
});



test("active production configuration and operator documentation contain no testnet path", () => {
  const files = [
    ".env.example",
    "../README.md",
    "../.github/workflows/contracts-ci.yml",
    "../.github/workflows/season-finalizer.yml",
    "../.github/workflows/season-lifecycle-keeper.yml",
    "../.github/workflows/merkle-season-finalizer.yml",
    "../.github/workflows/merkle-season-auditor.yml",
    "../docs/DEPLOYMENT_RUNBOOK.md",
    "../docs/PROJECT_STATUS.md",
    "SAFE_SEASON_WORKFLOW.md",
    "../docs/SEASONAL_GAMEPLAY_SPEC.md",
    "../docs/TECHNICAL_ARCHITECTURE.md",
    "../docs/IMPLEMENTATION_PROGRESS.md"
  ];
  for (const relative of files) {
    const content = fs.readFileSync(path.resolve(__dirname, "..", relative), "utf8");
    assert.doesNotMatch(content, /Sepolia|sepolia|4801|11155111/, relative);
  }
  const packageJson = fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8");
  assert.doesNotMatch(packageJson, /sepolia|4801|11155111/i);
});

test("operational Hardhat networks and season creation are restricted to World Chain Mainnet", () => {
  assert.match(hardhatConfig, /chainId:\s*480/);
  assert.match(hardhatConfig, /worldchain:\s*\{/);
  assert.doesNotMatch(hardhatConfig, /Sepolia|sepolia|4801|11155111/);
  assert.match(createSeason, /chainId !== 480/);
  assert.match(moduleSetup, /chainId !== 480/);
  assert.match(finalizer, /chainId\) !== 480/);
  assert.doesNotMatch(deploy, /Sepolia|sepolia|4801|11155111/);
});

test("Mainnet verifier checks the external 100-position schedule and MerklePrizeVault limits", () => {
  assert.match(productionVerifier, /chainId !== 480/);
  assert.match(productionVerifier, /PRIZE_SCHEDULE_BPS/);
  assert.match(productionVerifier, /MAX_WINNERS === 100 && schedule\.length === 100/);
  assert.match(productionVerifier, /scheduleBps === 10000n/);
  assert.match(productionVerifier, /vault\.MAX_WINNERS\(\)\) === 100n/);
  assert.match(productionVerifier, /vault\.PRIZE_CLAIM_WINDOW\(\)\) === 30n \* 24n \* 60n \* 60n/);
  assert.doesNotMatch(productionVerifier, /requiredAddress\("RANKING_ENGINE_ADDRESS"\)|scheduleLength|rankingEngineOf/);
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

test("scheduled keepers require an explicit Mainnet transaction gas cap", () => {
  assert.ok(keeperWorkflow.includes("WORLDCHAIN_MAX_TX_GAS"));
  assert.ok(keeperWorkflow.includes('test "$MAX_TX_GAS" -gt 0'));
  assert.ok(lifecycleWorkflow.includes("WORLDCHAIN_MAX_TX_GAS"));
  assert.ok(lifecycleWorkflow.includes('test "$WORLDCHAIN_MAX_TX_GAS" -gt 0'));
  assert.ok(merkleWorkerWorkflow.includes("WORLDCHAIN_MAX_TX_GAS"));
  assert.ok(merkleWorkerWorkflow.includes("MAX_TX_GAS:"));
  assert.ok(!merkleAuditorWorkflow.includes("WORLDCHAIN_MAX_TX_GAS"));
});

test("initial liquidity can be seeded before presale without opening token trading early", () => {
  assert.match(liquidityManager, /landPresaleDurationConfigured\(seasonId\)/);
  assert.match(liquidityManager, /seasonManager\.isSeasonActive\(seasonId\)/);
  assert.match(liquidityManager, /seasonManager\.emergencyPaused\(\)/);
  assert.match(liquidityManager, /block\.timestamp >= endTime/);
  assert.match(lifecycleKeeper, /ensureInitialPoolSeeded/);
  assert.match(lifecycleKeeper, /seedPool\(deadline/);
  assert.match(lifecycleKeeper, /waiting-for-presale-window/);
  assert.match(lifecycleKeeper, /requiredSeasonAllocation/);
  assert.match(liquidityManager, /onlyOwnerOrSeedAutomationKeeper/);
  assert.match(lifecycleWorkflow, /vars\.SEASON_LIFECYCLE_KEEPER_ENABLED == 'YES'/);
});

test("season lifecycle automation is main-only, permission-limited and explicitly enabled", () => {
  assert.ok(keeperWorkflow.includes("if: github.ref == 'refs/heads/main'"));
  assert.ok(keeperWorkflow.includes("CONFIRM_SEASON_FINALIZATION: ${{ secrets.CONFIRM_SEASON_FINALIZATION }}"));
  assert.ok(keeperWorkflow.includes("secrets.OPERATOR_PRIVATE_KEY"));
  assert.ok(keeperWorkflow.includes("vars.OPERATOR_ADDRESS"));
  assert.doesNotMatch(keeperWorkflow, /DEPLOYER_PRIVATE_KEY/);
  assert.doesNotMatch(keeperWorkflow, /cron:/);
  assert.match(keeperWorkflow, /group: world-colonies-season-lifecycle/);
  assert.match(lifecycleWorkflow, /group: world-colonies-season-lifecycle/);
  assert.ok(lifecycleWorkflow.includes("if: github.ref == 'refs/heads/main'"));
  assert.ok(lifecycleWorkflow.includes("vars.SEASON_LIFECYCLE_KEEPER_ENABLED == 'YES'"));
  assert.ok(lifecycleWorkflow.includes("secrets.OPERATOR_PRIVATE_KEY"));
  assert.ok(lifecycleWorkflow.includes("vars.OPERATOR_ADDRESS"));
  assert.match(hardhatConfig, /const signerPrivateKey = process\.env\.DEPLOYER_PRIVATE_KEY/);
  assert.doesNotMatch(hardhatConfig, /OPERATOR_PRIVATE_KEY/);
  assert.match(finalizer, /new ethers\.Wallet\(operatorKey, ethers\.provider\)/);
  assert.match(merkleFinalizer, /new ethers\.Wallet\(finalizerKey, ethers\.provider\)/);
  assert.ok(lifecycleWorkflow.includes('cron: "*/5 * * * *"'));
  assert.ok(lifecycleKeeper.includes("chainId) !== 480"));
  assert.ok(lifecycleKeeper.includes("manager.openLandSales(seasonId)"));
  assert.ok(lifecycleKeeper.includes("production.finalizeSeason"));
  assert.doesNotMatch(lifecycleKeeper, /ranking\.continueFinalization|rankingEngineOf/);
  assert.doesNotMatch(lifecycleKeeper, /vault\.finalizeSeason/);
  assert.match(lifecycleKeeper, /awaiting-admin-claim-launch/);
  assert.ok(lifecycleKeeper.includes("retryPendingLiquidity"));
});

test("lifecycle keeper closes production; Merkle root publisher only consumes the finalized snapshot", () => {
  assert.doesNotMatch(lifecycleKeeper, /rankingEngineOf|scheduleConfigured|prizeScheduleLength/);
  assert.match(lifecycleKeeper, /vault\.seasonFinalized\(seasonId\)/);
  assert.match(lifecycleKeeper, /vault\.finalizedAt\(seasonId\)/);
  assert.match(lifecycleKeeper, /vault\.sweepExpiredPrizes\(seasonId\)/);
  assert.match(lifecycleKeeper, /production\.finalizeSeason\(selected\.batchSize/);
  assert.match(merkleFinalizer, /production is not finalized by the lifecycle keeper yet/);
  assert.doesNotMatch(merkleFinalizer, /production\.finalizeSeason|rankingEngineOf|token\.rankingEngine|ranking\.finalized/);
});

test("populated-season benchmark activates claims immediately after the three admin checks", () => {
  assert.match(seasonBenchmark, /keepers\.prizeAuditChecks/);
  assert.match(seasonBenchmark, /setAuthorizedAuditor/);
  assert.match(seasonBenchmark, /vault\.connect\(auditor\)\.setAuditCheck/);
  assert.match(seasonBenchmark, /vault\.finalizeSeason\(seasonId\)/);
  assert.doesNotMatch(seasonBenchmark, /MERKLE_REVIEW_PERIOD|reviewEndsAt/);
});

test("Merkle workers cannot approve the admin stages or activate claims; owner retains manual control", () => {
  assert.match(merkleFinalizer, /seasonCount\(\)/);
  assert.match(merkleFinalizer, /productionEngineForSeason\(seasonId\)/);
  assert.match(merkleFinalizer, /prizeVaultForSeason\(seasonId\)/);
  assert.match(merkleFinalizer, /authorizedFinalizers\(seasonId,\s*operator\.address\)/);
  assert.match(merkleFinalizer, /publishMerkleRoot\(/);
  assert.match(merkleFinalizer, /auditCheckPassed\(seasonId, checkId\)/);
  assert.doesNotMatch(merkleFinalizer, /MERKLE_REVIEW_PERIOD|vault\.finalizeSeason\(/);
  assert.match(merkleAuditor, /independentlyRebuildSnapshot/);
  assert.doesNotMatch(merkleAuditor, /require\("\.\/ranking-indexer"\)/);
  assert.match(merkleAuditor, /assertSnapshotMatches/);
  assert.match(merkleAuditor, /requestedSeason === null/);
  assert.match(merkleAuditor, /Array\.from\(\{ length: seasonCount \}/);
  assert.match(merkleAuditor, /legacy-vault-or-auditor-role-not-supported/);
  assert.match(merkleAuditor, /vaultWriter\.setAuditCheck\(/);
  assert.doesNotMatch(merkleAuditor, /setAuthorizedFinalizer\(|cancelMerkleRoot\(|vaultWriter\.finalizeSeason\(/);
  assert.match(merkleVault, /setAuthorizedFinalizer\(uint256 seasonId, address finalizer, bool authorized\)/);
  assert.match(merkleVault, /setAuthorizedAuditor\(uint256 seasonId, address auditor, bool authorized\)/);
  assert.match(merkleVault, /AuditorCannotBeFinalizer/);
  assert.match(merkleVault, /FinalizerCannotBeAuditor/);
  assert.match(merkleVault, /function setAuditCheck\(uint256 seasonId, uint8 checkId, bool passed\) external/);
  assert.match(merkleVault, /authorizedAuditors\[seasonId\]\[msg\.sender\]/);
  assert.match(merkleVault, /OnlyAuthorizedAuditor/);
  assert.doesNotMatch(merkleVault, /MERKLE_REVIEW_PERIOD|MerkleReviewPeriodActive/);
  assert.match(merkleVault, /function finalizeSeason\(uint256 seasonId\) external onlySeasonAdmin/);
  assert.doesNotMatch(merkleVault, /onlySeasonAdminOrAuditor/);
  assert.match(merkleVault, /onlySeasonAdminOrFinalizer\(seasonId\)/);
  assert.match(merkleVault, /cancelMerkleRoot\(uint256 seasonId\)/);
  assert.match(merkleWorkerWorkflow, /vars\.ENABLE_MERKLE_FINALIZER == 'YES'/);
  assert.match(merkleWorkerWorkflow, /MERKLE_FINALIZER_PRIVATE_KEY/);
  assert.match(merkleWorkerWorkflow, /vars\.MERKLE_FINALIZER_ADDRESS/);
  assert.match(merkleWorkerWorkflow, /FINALIZER_NETWORK: worldchain/);
  assert.match(merkleAuditorWorkflow, /vars\.ENABLE_MERKLE_AUDITOR == 'YES'/);
  assert.match(merkleAuditorWorkflow, /MERKLE_AUDITOR_PRIVATE_KEY/);
  assert.match(merkleAuditor, /new ethers\.Wallet\(auditorKey, txProvider\)/);
  assert.match(merkleAuditor, /separate audit RPC/);
  assert.match(merkleAuditor, /independentlyRebuildSnapshot/);
  assert.doesNotMatch(merkleAuditor, /WORLDCHAIN_MAX_TX_GAS|maxTxGas/);
  assert.doesNotMatch(merkleAuditorWorkflow, /WORLDCHAIN_MAX_TX_GAS/);
  assert.match(merkleAuditorWorkflow, /WORLDCHAIN_AUDIT_RPC_URL/);
  assert.match(merkleAuditorWorkflow, /Leave SEASON_ID blank to audit all seasons/);
  assert.match(merkleWorkerWorkflow, /Leave SEASON_ID blank to process all configured seasons/);
  assert.doesNotMatch(merkleWorkerWorkflow, /PRODUCTION_ENGINE_ADDRESS|PRIZE_VAULT_ADDRESS/);
});

test("Mainnet deployment creates GasReserve and adapter under the approved Safe and pins the real operator and Keeper EOAs", () => {
  assert.match(deploy, /deployContract\("WorldChainWldToNativeEthAdapter"/);
  assert.match(deploy, /deployContract\("GasReserve"/);
  assert.match(deploy, /WORLDCHAIN_GAS_RESERVE\.operator/);
  assert.match(deploy, /WORLDCHAIN_GAS_RESERVE\.keeper/);
  assert.match(deploy, /DEPLOYER_EXPECTED_ADDRESS/);
  assert.match(deploy, /gasReserveConfiguration/);
  assert.match(deploy, /PENDING: Safe must call configureGasReserve/);
  assert.match(deploy, /PENDING: Development treasury EOA must approve/);
});

test("GasReserve automation is isolated to its own encrypted Keeper key and explicitly gated on Mainnet", () => {
  assert.match(gasReserveKeeperWorkflow, /vars\.GAS_RESERVE_KEEPER_ENABLED == 'YES'/);
  assert.match(gasReserveKeeperWorkflow, /secrets\.GAS_RESERVE_KEEPER_PRIVATE_KEY/);
  assert.match(gasReserveKeeperWorkflow, /secrets\.GAS_RESERVE_ADDRESS/);
  assert.match(gasReserveKeeperWorkflow, /refs\/heads\/main/);
  assert.match(gasReserveKeeperWorkflow, /npm run keeper:gas-reserve/);
});
