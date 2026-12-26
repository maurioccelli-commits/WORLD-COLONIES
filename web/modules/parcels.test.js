"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("./parcels.js"),"utf8");
const context={};
vm.runInNewContext(source+"\nthis.parcelDefensePercent=parcelDefensePercent; this.splitLandBatch=splitLandBatch;",context);
const calculate=context.parcelDefensePercent;
const splitBatch=context.splitLandBatch;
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

test("100 selected parcels are split into four independent batches of 25",()=>{
 const ids=Array.from({length:100},(_,i)=>i+1);
 const chunks=splitBatch(ids);
 assert.deepEqual(Array.from(chunks,chunk=>chunk.length),[25,25,25,25]);
 assert.deepEqual(Array.from(chunks).flatMap(chunk=>Array.from(chunk)),ids);
 assert.ok(chunks.every(chunk=>chunk.length<=25));
 assert.deepEqual(Array.from(splitBatch(Array.from({length:26},(_,i)=>i+1)),chunk=>chunk.length),[25,1]);
 assert.deepEqual(Array.from(splitBatch([7,9,11],2),chunk=>Array.from(chunk)),[[7,9],[11]]);
 assert.ok(source.includes("LAND_BATCH_MAX_PER_OPERATION=25"));
 assert.ok(source.includes("for(let index=0;index<chunks.length;index++)"));
 assert.ok(source.includes("submitAtomicBatch(["));
 assert.ok(source.includes("encodeFunctionData(\"approve\",[addr(\"landSale\"),total])"));
 assert.ok(source.includes("encodeFunctionData(\"buyLands\",[chunkIds.map(BigInt)])"));
 assert.ok(source.includes("parsed?.name===\"LandPurchased\""));
 assert.ok(source.includes("parsed?.name===\"LandsPurchased\""));
 assert.ok(source.includes("summary.firstLandId"));
 assert.ok(source.includes("summary.lastLandId"));
 assert.ok(source.includes("summary.prizeSeasonId"));
 assert.ok(source.includes("event.prizeSeasonId"));
 assert.ok(source.includes("event.totalPaid"));
 assert.ok(source.includes("event.prizeAmount"));
 assert.ok(source.includes("event.developmentAmount"));
 assert.ok(source.includes("event.creatorAmount"));
 assert.ok(source.includes("window.WC_WORLD_APP_BATCH_READY!==true"));
 assert.ok(source.includes("selectedLandBatch.delete(id)"));
});
