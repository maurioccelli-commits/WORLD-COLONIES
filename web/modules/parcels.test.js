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
 assert.ok(source.includes("currentProgression?currentProgression.defensePercentageOf(id):null"));
 assert.ok(source.includes("Defensa automática"));
 assert.doesNotMatch(source,/combatReservesOf|attackReserve|defenseReserve|defenseTokensForFullProtectionOf/);
});
test("parcel cards display only the unclaimed production and claimable complete hours",()=>{
 assert.ok(source.includes("currentProduction.pendingProduction(id)"));
 assert.ok(source.includes("Producción sin reclamar"));
 assert.ok(source.includes("horas completas para reclamar"));
 assert.ok(source.includes("refreshProductionClaimButton"));
});
test("parcel availability uses the contract's public sale inventory, not the global NFT cap",()=>{
 assert.ok(source.includes("currentSale.saleParcelsRemaining()"));
 assert.ok(source.includes("Number(saleRemaining)>0"));
 assert.ok(source.includes("const remaining=Number(saleRemaining)"));
 assert.doesNotMatch(source,/const remaining=Number\(maxLands\)-Number\(totalMinted\)/);
});
test("grouped parcel quantity accepts the full sale inventory and divides work into operations of at most 100",()=>{
 assert.ok(source.includes("requested<1||requested>16500"));
 assert.ok(source.includes("const quantity=Math.min(idsCount,100)"));
 assert.ok(source.includes("const requestedCost=price*BigInt(requested)"));
 assert.ok(source.includes("if(wldBalance<requestedCost)"));
 assert.ok(source.includes("buyAvailableLands.estimateGas(quantity"));
 assert.ok(source.includes("const blockBudget=BigInt(block.gasLimit)*60n/100n"));
 assert.ok(source.includes("const safe=gas*125n/100n<=gasBudget"));
 assert.ok(source.includes("prepared.push(quantity)"));
 assert.ok(source.includes("for(const quantity of prepared)await execute(quantity)"));
});
test("every parcel purchase lot uses contract-assigned IDs and atomic exact WLD approval plus purchase",()=>{
 assert.ok(source.includes('encodeFunctionData("approve",[addr("landSale"),total])'));
 assert.ok(source.includes('encodeFunctionData("buyAvailableLands",[quantity])'));
 assert.ok(source.includes("autoAssign:true,quantity"));
 assert.ok(source.includes('journal.update(row.id,{ids,status:"confirmed"'));
 assert.ok(source.includes('parsed?.name==="LandPurchased"'));
 assert.ok(source.includes('parsed?.name==="LandsPurchased"'));
 assert.ok(source.includes("summaryValid=quantity===1?!summary"));
 assert.ok(source.includes("window.WC_WORLD_APP_BATCH_READY!==true"));
 assert.ok(source.includes('encodeFunctionData("buyLand",[id])'));
 assert.ok(!source.includes('encodeFunctionData("buyLands"'));
 assert.ok(!source.includes("selectedLandBatch"));
});
test("parcel purchase reconciliation validates the exact 72.5/12.5/5/10 split",()=>{
 const amounts=landAmounts(10000n);
 assert.equal(amounts.prize,7250n);
 assert.equal(amounts.development,1250n);
 assert.equal(amounts.liquidity,500n);
 assert.equal(amounts.creator,1000n);
 assert.equal(amounts.prize+amounts.development+amounts.liquidity+amounts.creator,10000n);
 assert.ok(source.includes("liquidityAmount)===liquidity"));
 assert.doesNotMatch(source,/price\*7500n|price\*1500n/);
});
test("World App parcel purchases remain fail-closed until a real MiniKit batch and receipt test enables them",()=>{
 const bootstrap=fs.readFileSync(require.resolve("./world-app.js"),"utf8");
 assert.ok(bootstrap.includes("WC_WORLD_APP_BATCH_READY=false"));
 assert.ok(source.includes("window.WC_WORLD_APP_BATCH_READY!==true"));
 assert.ok(source.includes("La compra agrupada no está habilitada"));
 assert.ok(source.includes('setDisabled("buyBtn",!saleAvailable||window.WC_WORLD_APP_BATCH_READY!==true)'));
});

test("selected free parcels keep their detail panel visible even when purchase is unavailable",()=>{
 assert.ok(source.includes("const showDetails=!!id;"));
 assert.ok(source.includes('$("targetHeader").style.display=showDetails?"":"none";'));
 assert.ok(source.includes('btn.style.display=canBuy?"":"none";'));
});
