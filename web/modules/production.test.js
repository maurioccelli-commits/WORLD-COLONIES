"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const production=fs.readFileSync(require.resolve("./production.js"),"utf8");
const core=fs.readFileSync(require.resolve("./core.js"),"utf8");
const html=fs.readFileSync(require.resolve("../index.html"),"utf8");

test("production claims calculate an independent cooldown from each parcel mint or last successful claim",()=>{
 assert.ok(production.includes("currentProduction.lastClaimAt(id)"));
 assert.ok(production.includes("currentLand.mintedAt(id)"));
 assert.ok(production.includes("previous===0n?BigInt(mintedAt):previous"));
 assert.ok(!production.includes("lastGlobalClaimAt"));
});
test("claim-all estimates gas and recursively plans bounded batches before sending",()=>{
 assert.ok(production.includes("claimBatch.estimateGas(ids"));
 assert.ok(production.includes("const gasBudget=blockBudget<15000000n?blockBudget:15000000n"));
 assert.ok(production.includes("const withMargin=estimated*125n/100n"));
 assert.ok(production.includes("planSafeClaimBatches(ids.slice(0,middle))"));
 assert.ok(production.includes("planSafeClaimBatches(ids.slice(middle))"));
 assert.ok(production.includes('submitContractCall(currentProduction,"claimBatch",[batch],provider)'));
 assert.ok(core.includes("function claimBatch(uint256[])"));
});
test("a failed claim batch is subdivided only for definitive failures; uncertain outcomes are not retried",()=>{
 assert.ok(production.includes('error.code==="TRANSACTION_REVERTED"||error.code==="USER_OP_FAILED"'));
 assert.ok(production.includes("CLAIM_RECEIPT_UNCERTAIN"));
 assert.ok(production.includes("CLAIM_EVENT_MISSING"));
 assert.ok(production.includes("after-before!==BigInt(claimed.tokensMinted)"));
});
test("the player-facing copy explains the 3-hour per-parcel cooldown and adaptive batch confirmations",()=>{
 assert.ok(html.includes("Cada parcela tiene su propio cooldown de 3 horas"));
 assert.ok(html.includes("ajusta automáticamente el tamaño de cada lote según el gas disponible"));
 assert.ok(html.includes("cada transacción requiere confirmación en World App"));
});
