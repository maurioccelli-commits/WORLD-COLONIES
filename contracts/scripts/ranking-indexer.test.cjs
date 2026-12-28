"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Interface}=require("ethers");
const {eligibleAccountsFromLogs,allocatePrizes,leafHash,buildMerkleTree,verifyProof,validateScanRange,normalizeScanRange}=require("./ranking-indexer");

test("eligibility event scan discovers mint, move, consume and burn participants",()=>{
 const iface=new Interface([
  "event EligibleMint(address indexed account,uint256 amount)",
  "event EligibleMoved(address indexed from,address indexed to,uint256 amount)",
  "event EligibilityConsumed(address indexed account,uint256 amount,uint256 remaining)",
  "event CombatCostBurned(address indexed account,uint256 amount,uint256 eligibleConsumed)"
 ]);
 const accounts=[
  "0x0000000000000000000000000000000000000001",
  "0x0000000000000000000000000000000000000002",
  "0x0000000000000000000000000000000000000003"
 ];
 const logs=[
  iface.encodeEventLog(iface.getEvent("EligibleMint"),[accounts[0],10]),
  iface.encodeEventLog(iface.getEvent("EligibleMoved"),[accounts[0],accounts[1],3]),
  iface.encodeEventLog(iface.getEvent("EligibilityConsumed"),[accounts[1],1,2]),
  iface.encodeEventLog(iface.getEvent("CombatCostBurned"),[accounts[2],2,2])
 ].map(log=>({topics:log.topics,data:log.data}));
 assert.deepEqual(eligibleAccountsFromLogs(logs),accounts);
});

test("off-chain prize allocation shares occupied tie positions and leaves vacant shares reserved",()=>{
 const ranked=[
  {account:"0x0000000000000000000000000000000000000001",score:100n},
  {account:"0x0000000000000000000000000000000000000002",score:90n},
  {account:"0x0000000000000000000000000000000000000003",score:90n},
  {account:"0x0000000000000000000000000000000000000004",score:80n}
 ];
 const winners=allocatePrizes(ranked,100000n);
 assert.deepEqual(winners.map(row=>row.amount),[20000n,12500n,12500n,8000n]);
 assert.equal(winners.reduce((sum,row)=>sum+row.amount,0n),53000n);
 assert.deepEqual(winners.map(row=>row.rank),[1,2,3,4]);
});

test("cutoff ties are all included and indivisible remainder stays in the vault",()=>{
 const ranked=Array.from({length:35},(_,i)=>({
  account:"0x"+(i+1).toString(16).padStart(40,"0"),
  score:i<29?BigInt(100-i):1n
 }));
 const winners=allocatePrizes(ranked,1000000n);
 assert.equal(winners.length,35);
 assert.equal(winners.reduce((sum,row)=>sum+row.amount,0n),999998n); // 2 indivisible units remain reserved in the vault
});

test("Merkle proofs bind season, snapshot block, account, score, rank and amount",()=>{
 const entries=[
  {account:"0x0000000000000000000000000000000000000001",score:100n,rank:1,amount:500n},
  {account:"0x0000000000000000000000000000000000000002",score:90n,rank:2,amount:300n},
  {account:"0x0000000000000000000000000000000000000003",score:80n,rank:3,amount:200n}
 ];
 const leaves=entries.map(row=>leafHash(7,123,row.account,row.score,row.rank,row.amount));
 const tree=buildMerkleTree(leaves);
 for(let i=0;i<entries.length;i++)assert.equal(verifyProof(leaves[i],tree.proofs[i],tree.root),true);
 const wrong=leafHash(8,123,entries[0].account,entries[0].score,entries[0].rank,entries[0].amount);
 assert.equal(verifyProof(wrong,tree.proofs[0],tree.root),false);
});

test("snapshot scan rejects invalid or future deployment ranges before building a root",()=>{
 assert.doesNotThrow(()=>validateScanRange(100,100,10000));
 assert.throws(()=>validateScanRange(101,100,10000),/after the requested snapshot block/);
 assert.throws(()=>validateScanRange(-1,100,10000),/non-negative safe integer/);
 assert.throws(()=>validateScanRange(0,100,0),/positive safe integer/);
 assert.throws(()=>validateScanRange(0,Number.MAX_SAFE_INTEGER+1,10000),/non-negative safe integer/);
});

test("scan range normalization safely converts numeric configuration values",()=>{
 assert.deepEqual(normalizeScanRange("100",5000,"2500"),{fromBlock:100,chunkSize:2500});
 assert.throws(()=>normalizeScanRange("invalid",5000,"2500"),/non-negative safe integer/);
 assert.throws(()=>normalizeScanRange("100",5000,"invalid"),/positive safe integer/);
 assert.throws(()=>normalizeScanRange("5001",5000,"2500"),/after the requested snapshot block/);
});
