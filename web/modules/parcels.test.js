"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("./parcels.js"),"utf8");
const context={};
vm.runInNewContext(source+"\\nthis.landPurchaseAmounts=landPurchaseAmounts;",context);
const landAmounts=context.landPurchaseAmounts;

test("parcel cards show defense from each parcel's actual progression state",()=>{
 assert.match(source,/currentProgression\\?currentProgression\\.defensePercentageOf\\(id\\):null/);
 assert.match(source,/Defensa automática/);
 assert.doesNotMatch(source,/combatReservesOf|attackReserve|defenseReserve|defenseTokensForFullProtectionOf/);
});
test("parcel cards display only the unclaimed production and claimable complete hours",()=>{
 assert.match(source,/currentProduction\\.pendingProduction\\(id\\)/);
 assert.match(source,/Producción sin reclamar/);
 assert.match(source,/horas completas para reclamar/);
 assert.match(source,/refreshProductionClaimButton/);
});
test("grouped parcel quantity accepts the full sale inventory and divides work into operations of at most 100",()=>{
 assert.match(source,/requested<1\\|\\|requested>16500/);
 assert.match(source,/const quantity=Math\\.min\\(idsCount,100\\)/);
 assert.match(source,/buyAvailableLands\\.estimateGas\\(quantity/);
 assert.match(source,/const blockBudget=BigInt\\(block\\.gasLimit\\)\\*60n\\/100n/);
 assert.match(source,/const safe=gas\\*125n\\/100n<=gasBudget/);
 assert.match(source,/prepared\\.push\\(quantity\\)/);
 assert.match(source,/for\\(const quantity of prepared\\)await execute\\(quantity\\)/);
});
test("every parcel purchase lot uses contract-assigned IDs and atomic exact WLD approval plus purchase",()=>{
 assert.match(source,/encodeFunctionData\\("approve",\\[addr\\("landSale"\\),total\\]\\)/);
 assert.match(source,/encodeFunctionData\\("buyAvailableLands",\\[quantity\\]\\)/);
 assert.match(source,/autoAssign:true,quantity/);
 assert.match(source,/journal\\.update\\(row\\.id,\\{ids,status:"confirmed"/);
 assert.match(source,/parsed\\.name==="LandPurchased"/);
 assert.match(source,/parsed\\.name==="LandsPurchased"/);
 assert.match(source,/summaryValid=quantity===1\\?!summary/);
 assert.match(source,/window\\.WC_WORLD_APP_BATCH_READY!==true/);
 assert.match(source,/encodeFunctionData\\("buyLand",\\[id\\]\\)/);
 assert.doesNotMatch(source,/encodeFunctionData\\("buyLands"/);
 assert.doesNotMatch(source,/selectedLandBatch/);
});
test("parcel purchase reconciliation validates the exact 72.5/12.5/5/10 split",()=>{
 const amounts=landAmounts(10000n);
 assert.equal(amounts.prize,7250n);
 assert.equal(amounts.development,1250n);
 assert.equal(amounts.liquidity,500n);
 assert.equal(amounts.creator,1000n);
 assert.equal(amounts.prize+amounts.development+amounts.liquidity+amounts.creator,10000n);
 assert.match(source,/liquidityAmount\\)===liquidity/);
 assert.doesNotMatch(source,/price\\*7500n|price\\*1500n/);
});
test("World App parcel purchases remain fail-closed until a real MiniKit batch and receipt test enables them",()=>{
 const bootstrap=fs.readFileSync(require.resolve("./world-app.js"),"utf8");
 assert.match(bootstrap,/WC_WORLD_APP_BATCH_READY=false/);
 assert.match(source,/window\\.WC_WORLD_APP_BATCH_READY!==true/);
 assert.match(source,/La compra agrupada no está habilitada/);
 assert.match(source,/setDisabled\\("buyBtn",!saleAvailable\\|\\|window\\.WC_WORLD_APP_BATCH_READY!==true\\)/);
});
