"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const source=fs.readFileSync(require.resolve("./core.js"),"utf8");

test("land sale ABI exposes the atomic quantity purchase and both reconciliation events",()=>{
 assert.match(source,/function buyAvailableLands\(uint256 quantity\) returns\(uint256 firstLandId\)/);
 assert.match(source,/event LandPurchased\(address indexed buyer,uint256 indexed landId,uint256 indexed prizeSeasonId,uint256 totalPaid,uint256 prizeAmount,uint256 developmentAmount,uint256 liquidityAmount,uint256 creatorAmount\)/);
 assert.match(source,/event LandsPurchased\(address indexed buyer,uint256 indexed prizeSeasonId,uint256 quantity,uint256 totalPaid,uint256 firstLandId,uint256 lastLandId\)/);
});

test("avatar sale ABI matches the contract's four-way revenue event",()=>{
 assert.match(source,/event AvatarsPurchased\(address indexed buyer,uint256 indexed prizeSeasonId,uint256 quantity,uint256 totalPaid,uint256 prizeAmount,uint256 developmentAmount,uint256 liquidityAmount,uint256 creatorAmount,uint256 firstTokenId\)/);
});


test("season token ABI uses persistent ranking score and exposes no removed CLY reserve or eligibility getters",()=>{
 const tokenAbi=source.match(/const TOKEN_ABI=\[(.*?)\];/s)?.[1]||"";
 assert.match(tokenAbi,/rankingScoreOf\(address\)/);
 assert.match(tokenAbi,/freeBalanceOf\(address\)/);
 for(const removed of ["eligibleBalanceOf","activeAttackReserveOf","attackReserveOf","attackReserveUntil","defenseReserveOf","activeDefenseReserveOf"]) assert.ok(!tokenAbi.includes(removed),"removed getter remains in player ABI: "+removed);
});
