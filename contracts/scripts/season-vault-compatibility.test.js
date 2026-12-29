"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const contractsDir = path.join(__dirname, "..");
const deploy = fs.readFileSync(path.join(__dirname, "deploy-season-modules.js"), "utf8");
const merkleFinalizer = fs.readFileSync(path.join(__dirname, "finalize-merkle-season.js"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(contractsDir, "package.json"), "utf8"));
const indexer = fs.readFileSync(path.join(__dirname, "ranking-indexer.js"), "utf8");
const { allocatePrizes, PRIZE_SCHEDULE_BPS, MAX_WINNERS } = require("./ranking-indexer");

test("100-position season deployment requires MerklePrizeVault and its 24-hour review window", () => {
  assert.match(deploy, /function ROOT_REVIEW_PERIOD\(\) view returns\(uint64\)/);
  assert.match(deploy, /vault\.ROOT_REVIEW_PERIOD\(\)/);
  assert.match(deploy, /BigInt\(vaultReviewPeriod\) !== 86400n/);
  assert.match(deploy, /PrizeVault legado de 30 puestos no es compatible/);
});

test("default season finalizer uses Merkle claims; legacy finalizer remains explicit", () => {
  assert.equal(packageJson.scripts["finalize:season"], "hardhat run scripts/finalize-merkle-season.js --network worldchainSepolia");
  assert.equal(packageJson.scripts["finalize:merkle-season"], packageJson.scripts["finalize:season"]);
  assert.equal(packageJson.scripts["finalize:legacy-season"], "hardhat run scripts/finalize-season.js --network worldchainSepolia");
  assert.match(merkleFinalizer, /chainId\) !== 4801/);
  assert.match(merkleFinalizer, /ROOT_REVIEW_PERIOD\(\)/);
  assert.match(merkleFinalizer, /CONFIRM_MERKLE_SEASON_FINALIZATION !== "YES"/);
  assert.match(merkleFinalizer, /SEASON_ID debe indicar explícitamente/);
  assert.doesNotMatch(merkleFinalizer, /requestedSeason === null/);
  assert.match(merkleFinalizer, /not authorized for root publication\/finality/);
});

test("Merkle indexer uses the approved 100-position prize schedule and redistributes the full pool", () => {
  assert.match(indexer, /const MAX_WINNERS = 100/);
  assert.match(indexer, /1500,1000,700,500,400,350,300,250,200,150/);
  assert.match(indexer, /Array\(20\)\.fill\(100\)/);
  assert.match(indexer, /Array\(20\)\.fill\(50\)/);
  assert.match(indexer, /Array\(50\)\.fill\(33\)/);
  assert.match(indexer, /occupiedWeight/);
  assert.match(indexer, /allocated !== pool/);
});

test("100-position schedule sums to 100% and redistributes all WLD with fewer winners", () => {
  assert.equal(MAX_WINNERS, 100);
  assert.equal(PRIZE_SCHEDULE_BPS.length, 100);
  assert.equal(PRIZE_SCHEDULE_BPS.reduce((sum, share) => sum + share, 0), 10000);
  const rows = Array.from({ length: 50 }, (_, index) => ({ account: "0x" + (index + 1).toString(16).padStart(40, "0"), score: String(1000 - index) }));
  const allocated = allocatePrizes(rows, 1000000n);
  assert.equal(allocated.length, 50);
  assert.equal(allocated.reduce((sum, row) => sum + row.amount, 0n), 1000000n);
  assert.equal(allocated[0].rank, 1);
  assert.equal(allocated[49].rank, 50);
});
