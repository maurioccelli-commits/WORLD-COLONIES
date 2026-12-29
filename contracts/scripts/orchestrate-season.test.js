"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "orchestrate-season.js"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));

test("orchestrator is restricted to World Chain Sepolia and individual-wallet trial administration", () => {
  assert.match(source, /chainId\) !== 4801/);
  assert.match(source, /single-owner/);
  assert.match(source, /ADMIN_OWNER_ADDRESS/);
  assert.match(source, /getCode\(process\.env\.ADMIN_OWNER_ADDRESS\)/);
  assert.match(source, /La administración Safe todavía no está habilitada/);
});

test("all season prices and duration must be supplied explicitly", () => {
  for (const key of ["LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD", "ATTACK_BOOST_PRICE_WLD", "SEASON_DURATION_DAYS", "PRESALE_DURATION_DAYS"]) {
    assert.ok(source.includes('"' + key + '"'), "missing validation for " + key);
  }
  assert.match(source, /Faltan decisiones o direcciones obligatorias/);
  assert.match(source, /approvalRequired: true/);
  assert.match(source, /SEASON_CONFIG_PATH/);
  assert.match(source, /administratorApproved !== true/);
  assert.match(source, /openSalesApproved !== false/);
});

test("execution requires explicit approval and leaves sales closed", () => {
  assert.match(source, /CONFIRM_SEASON_ORCHESTRATION !== "YES"/);
  assert.match(source, /salesOpen: false/);
  assert.match(source, /productionFinalized\(\)/);
  assert.match(source, /seasonFinalized\(beforeCount\)/);
  assert.match(source, /Las ventas siguen cerradas/);
});

test("orchestration runs creation before module deployment and refuses blind retries", () => {
  const createIndex = source.indexOf('runHardhat("create-season.js"');
  assert.ok(createIndex >= 0);
  assert.ok(source.indexOf('runHardhat("deploy-season-modules.js"', createIndex) > createIndex);
  assert.match(source, /No se repetirá automáticamente ninguna etapa/);
  assert.match(source, /season-created-price-configuration-incomplete/);
  assert.match(source, /module-preparation-incomplete/);
  assert.match(source, /seasonId !== beforeCount \+ 1n/);
});

test("partial season recovery requires an explicit ID, matching config and pre-presale state", () => {
  assert.match(source, /RESUME_SEASON_ID/);
  assert.match(source, /season-created-needs-module-preparation/);
  assert.match(source, /module-preparation-incomplete/);
  assert.match(source, /wiringStatus/);
  assert.match(source, /No se reintenta automáticamente: requiere reconciliar/);
  assert.match(source, /La configuración actual no coincide exactamente/);
  assert.match(source, /La preventa ya comenzó/);
  assert.match(source, /Se detectó configuración parcial de módulos/);
  assert.match(source, /No se creará otra temporada/);
});

test("package exposes the orchestration command", () => {
  assert.equal(pkg.scripts["orchestrate:season"], "hardhat run scripts/orchestrate-season.js --network worldchainSepolia");
});

test("presale is scheduled before gameplay and does not generate production", () => {
  const manager = fs.readFileSync(path.join(__dirname, "../contracts/seasonal/SeasonManager.sol"), "utf8");
  const production = fs.readFileSync(path.join(__dirname, "../contracts/../contracts/seasonal/ProductionEngine.sol"), "utf8");
  const creator = fs.readFileSync(path.join(__dirname, "create-season.js"), "utf8");
  assert.match(manager, /presaleStartTimeOf/);
  assert.match(manager, /block\.timestamp >= presaleStartTimeOf\[seasonId\]/);
  assert.match(manager, /SeasonState\.Presale/);
  assert.match(creator, /durationDays, presaleDays/);
  assert.match(creator, /presaleDays \* 86400n/);
  assert.match(production, /if \(productionStart < seasonStartTime\) productionStart = seasonStartTime/);
  assert.match(production, /uint256\(productionStart\) \+ CLAIM_INTERVAL/);
  assert.match(source, /presalePurchasesGenerateProduction: false/);
});

test("presale duration is configurable and defaults to three days in the example", () => {
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, "../season-config.example.json"), "utf8"));
  assert.equal(example.season.presaleDays, 3);
  assert.match(source, /presaleDays: Number\(process\.env\.PRESALE_DURATION_DAYS\)/);
  assert.match(source, /PRESALE_DURATION_DAYS debe ser un entero entre 0 y 30/);
});


test("resume state is written as valid JSON and partial module deployment is not retried blindly", () => {
  assert.ok(source.includes('JSON.stringify(state, null, 2) + "\\n"'));
  assert.match(source, /state\.stage = "module-preparation-incomplete"/);
  assert.match(source, /La temporada no está en una etapa reanudable segura/);
  assert.match(source, /requiere recuperación manual con las direcciones existentes/);
});
