"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");

const production=fs.readFileSync(require.resolve("./production.js"),"utf8");
const core=fs.readFileSync(require.resolve("./core.js"),"utf8");
const html=fs.readFileSync(require.resolve("../index.html"),"utf8");

test("production claims calculate an independent cooldown from each parcel mint or last successful claim",()=>{
 assert.match(production,/currentProduction\.lastClaimAt\(id\)/);
 assert.match(production,/currentLand\.mintedAt\(id\)/);
 assert.match(production,/previous===0n\?BigInt\(mintedAt\):previous/);
 assert.doesNotMatch(production,/lastGlobalClaimAt/);
});

test("claim all is split into bounded batches of at most 100 parcels",()=>{
 assert.match(production,/const totalBatches=Math\.ceil\(claimableIds\.length\/100\)/);
 assert.match(production,/for\(let offset=0;offset<claimableIds\.length;offset\+=100\)/);
 assert.match(production,/claimableIds\.slice\(offset,offset\+100\)/);
 assert.match(production,/submitContractCall\(currentProduction,"claimBatch",\[batch\],provider\)/);
 assert.match(core,/function claimBatch\(uint256\[\]\)/);
});

test("each completed batch is reconciled against its on-chain event and CLY balance",()=>{
 assert.match(core,/event ProductionClaimed\(address indexed owner,uint256 indexed seasonId,uint256\[\] landIds,uint256 tokensMinted,uint64 claimedAt\)/);
 assert.match(production,/parsed\.name==="ProductionClaimed"/);
 assert.match(production,/after-before!==BigInt\(claimed\.tokensMinted\)/);
 assert.match(production,/Se confirmaron .* lote/);
});

test("the player-facing copy explains the 3-hour per-parcel cooldown and batch confirmations",()=>{
 assert.match(html,/Cada parcela tiene su propio cooldown de 3 horas/);
 assert.match(html,/lotes de hasta 100/);
});
