"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("./parcels.js"),"utf8");
const context={};
vm.runInNewContext(source+"\nthis.parcelDefensePercent=parcelDefensePercent;",context);
const calculate=context.parcelDefensePercent;
const token=10n**18n;
test("parcel defense is based on the assigned reserve divided across all owned parcels",()=>{
 assert.equal(calculate(700n*token,7,100n*token,100n*token),100n*token);
 assert.equal(calculate(700n*token,7,200n*token,100n*token),50n*token);
});
test("defense is capped by each parcel specialization",()=>{
 assert.equal(calculate(1540n*token,7,200n*token,110n*token),110n*token);
 assert.equal(calculate(1540n*token,7,200n*token,100n*token),100n*token);
});
test("missing reserve or missing progression data does not fabricate defense",()=>{
 assert.equal(calculate(0n,3,100n*token,100n*token),0n);
 assert.equal(calculate(100n*token,0,100n*token,100n*token),null);
 assert.equal(calculate(100n*token,1,0n,100n*token),null);
});
test("parcel UI no longer uses the wallet's total token balance as defense",()=>{
 assert.doesNotMatch(source,/ownerBalance/);
 assert.match(source,/combatReservesOf\(requestedWallet\)/);
 assert.match(source,/defenseTokensForFullProtectionOf\(id\)/);
 assert.match(source,/defenseCapOf\(id\)/);
});

test("100-parcel UI batch sends exact approve plus one buyLands call and verifies every receipt event",()=>{
 assert.match(source,/selectedLandBatch\.size>=100/);
 assert.match(source,/price\*BigInt\(ids\.length\)/);
 assert.match(source,/submitAtomicBatch\(\[/);
 assert.match(source,/encodeFunctionData\("approve",\[addr\("landSale"\),total\]\)/);
 assert.match(source,/encodeFunctionData\("buyLands",\[ids\.map\(BigInt\)\]\)/);
 assert.match(source,/parsed\?\.name==="LandPurchased"/);
 assert.match(source,/parsed\?\.name==="LandsPurchased"/);
 assert.match(source,/summary\.firstLandId/);
 assert.match(source,/summary\.lastLandId/);
 assert.match(source,/summary\.prizeSeasonId/);
 assert.match(source,/event\.prizeSeasonId/);
 assert.match(source,/event\.totalPaid/);
 assert.match(source,/event\.prizeAmount/);
 assert.match(source,/event\.developmentAmount/);
 assert.match(source,/event\.creatorAmount/);
 assert.match(source,/window\.WC_WORLD_APP_BATCH_READY!==true/);
});
