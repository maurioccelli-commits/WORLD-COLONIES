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

test("automatic quantity purchases use contract-assigned IDs and bounded 25-parcel operations",()=>{
 assert.ok(source.includes("LAND_BATCH_MAX_PER_OPERATION=25"));
 assert.ok(source.includes("requested<1||requested>100"));
 assert.ok(source.includes("for(let offset=0;offset<requested;offset+=LAND_BATCH_MAX_PER_OPERATION)"));
 assert.ok(source.includes("quantity=Math.min(LAND_BATCH_MAX_PER_OPERATION,requested-offset)"));
 assert.ok(source.includes("encodeFunctionData(\"buyAvailableLands\",[quantity])"));
 assert.ok(source.includes("autoAssign:true,quantity"));
 assert.ok(source.includes("journal.update(row.id,{ids,status:\"confirmed\""));
 assert.ok(source.includes("expectedIds=row.ids.length?[...row.ids]:[...events.keys()]"));
 assert.match(source,/summaryValid=quantity===1\\s*\\?\\s*!summary\\s*:\\s*!!summary/);
 assert.ok(source.includes("window.WC_WORLD_APP_BATCH_READY!==true"));
 assert.ok(source.includes("encodeFunctionData(\"buyLand\",[id])"));
 assert.doesNotMatch(source,/encodeFunctionData\(\"buyLands\"/);
 assert.doesNotMatch(source,/selectedLandBatch/);
 assert.doesNotMatch(source,/addSelectedLandToBatch|buySelectedLandBatch|clearLandBatch/);
});
