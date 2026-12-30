"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");

const production=fs.readFileSync(require.resolve("./production.js"),"utf8");
const core=fs.readFileSync(require.resolve("./core.js"),"utf8");
const html=fs.readFileSync(require.resolve("../index.html"),"utf8");

test("production claims calculate an independent cooldown from each parcel mint or last successful claim",()=>{
 assert.match(production,/currentProduction\\.lastClaimAt\\(id\\)/);
 assert.match(production,/currentLand\\.mintedAt\\(id\\)/);
 assert.match(production,/previous===0n\\?BigInt\\(mintedAt\\):previous/);
 assert.doesNotMatch(production,/lastGlobalClaimAt/);
});

test("claim-all estimates gas and recursively plans bounded batches before sending",()=>{
 assert.match(production,/claimBatch\\.estimateGas\\(ids/);
 assert.match(production,/const gasBudget=blockBudget<15000000n\\?blockBudget:15000000n/);
 assert.match(production,/const withMargin=estimated\\*125n\\/100n/);
 assert.match(production,/planSafeClaimBatches\\(ids\\.slice\\(0,middle\\)\\)/);
 assert.match(production,/planSafeClaimBatches\\(ids\\.slice\\(middle\\)\\)/);
 assert.match(production,/submitContractCall\\(currentProduction,"claimBatch",\\[batch\\],provider\\)/);
 assert.match(core,/function claimBatch\\(uint256\\[\\]\\)/);
});

test("a failed claim batch is subdivided only for definitive failures; uncertain outcomes are not retried",()=>{
 assert.match(production,/error\\.code==="TRANSACTION_REVERTED"\\|\\|error\\.code==="USER_OP_FAILED"/);
 assert.match(production,/CLAIM_RECEIPT_UNCERTAIN/);
 assert.match(production,/CLAIM_EVENT_MISSING/);
 assert.match(production,/after-before!==BigInt\\(claimed\\.tokensMinted\\)/);
});

test("the player-facing copy explains the 3-hour per-parcel cooldown and adaptive batch confirmations",()=>{
 assert.match(html,/Cada parcela tiene su propio cooldown de 3 horas/);
 assert.match(html,/ajusta automáticamente el tamaño de cada lote según el gas disponible/);
 assert.match(html,/cada transacción requiere confirmación en World App/);
});
