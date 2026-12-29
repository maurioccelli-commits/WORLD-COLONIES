"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("./parcels.js"),"utf8");
const context={};
vm.runInNewContext(source+"\nthis.landPurchaseAmounts=landPurchaseAmounts;",context);
const landAmounts=context.landPurchaseAmounts;

test("parcel cards show defense from each parcel's actual progression state",()=>{
 assert.match(source,/currentProgression\?currentProgression\.defensePercentageOf\(id\):null/);
 assert.match(source,/Defensa automática/);
 assert.doesNotMatch(source,/combatReservesOf|attackReserve|defenseReserve|defenseTokensForFullProtectionOf/);
});

test("parcel cards display only the unclaimed production and claimable complete hours",()=>{
 assert.match(source,/currentProduction\.pendingProduction\(id\)/);
 assert.match(source,/Producción sin reclamar/);
 assert.match(source,/horas completas acumuladas/);
 assert.match(source,/refreshProductionClaimButton/);
 assert.match(source,/lastParcelClaimAt/);
 assert.match(source,/data-claim-ready/);
 assert.match(source,/claimSingleProduction/);
});

test("a 1–100 parcel request is submitted as one atomic operation",()=>{
 assert.ok(source.includes("LAND_BATCH_MAX_PER_OPERATION=100"));
 assert.ok(source.includes("requested<1||requested>100"));
 assert.ok(source.includes("for(let offset=0;offset<requested;offset+=LAND_BATCH_MAX_PER_OPERATION)"));
 assert.ok(source.includes("quantity=Math.min(LAND_BATCH_MAX_PER_OPERATION,requested-offset)"));
 assert.ok(source.includes("submitAtomicBatch(["));
 assert.ok(source.includes('encodeFunctionData("approve"'));
 assert.ok(source.includes('encodeFunctionData("buyAvailableLands",[quantity])'));
});
test("automatic quantity purchases use contract-assigned IDs and one atomic operation for up to 100 parcels",()=>{
 assert.ok(source.includes("LAND_BATCH_MAX_PER_OPERATION=100"));
 assert.ok(source.includes("requested<1||requested>100"));
 assert.ok(source.includes("for(let offset=0;offset<requested;offset+=LAND_BATCH_MAX_PER_OPERATION)"));
 assert.ok(source.includes("quantity=Math.min(LAND_BATCH_MAX_PER_OPERATION,requested-offset)"));
 assert.ok(source.includes("encodeFunctionData(\"buyAvailableLands\",[quantity])"));
 assert.ok(source.includes("autoAssign:true,quantity"));
 assert.ok(source.includes("journal.update(row.id,{ids,status:\"confirmed\""));
 assert.ok(source.includes("expectedIds=row.ids.length?[...row.ids]:[...events.keys()]"));
 assert.match(source,/summaryValid=quantity===1\s*\?\s*!summary\s*:\s*!!summary/);
 assert.ok(source.includes("window.WC_WORLD_APP_BATCH_READY!==true"));
 assert.ok(source.includes("encodeFunctionData(\"buyLand\",[id])"));
 assert.doesNotMatch(source,/encodeFunctionData\(\"buyLands\"/);
 assert.doesNotMatch(source,/selectedLandBatch/);
 assert.doesNotMatch(source,/addSelectedLandToBatch|buySelectedLandBatch|clearLandBatch/);
});

test("parcel purchase reconciliation validates the contract's exact 72.5/12.5/5/10 split",()=>{
 const amounts=landAmounts(10000n);
 assert.equal(amounts.prize,7250n);
 assert.equal(amounts.development,1250n);
 assert.equal(amounts.liquidity,500n);
 assert.equal(amounts.creator,1000n);
 assert.equal(amounts.prize+amounts.development+amounts.liquidity+amounts.creator,10000n);
 assert.match(source,/liquidityAmount\)===liquidity/);
 assert.doesNotMatch(source,/price\*7500n|price\*1500n/);
});

test("World App parcel purchases remain fail-closed until a real MiniKit batch and receipt test enables them",()=>{
 const bootstrap=fs.readFileSync(require.resolve("./world-app.js"),"utf8");
 assert.match(bootstrap,/WC_WORLD_APP_BATCH_READY=false/);
 assert.match(source,/window\.WC_WORLD_APP_BATCH_READY!==true/);
 assert.match(source,/La compra agrupada no está habilitada/);
 assert.match(source,/setDisabled\("buyBtn",!saleAvailable\|\|window\.WC_WORLD_APP_BATCH_READY!==true\)/);
});
