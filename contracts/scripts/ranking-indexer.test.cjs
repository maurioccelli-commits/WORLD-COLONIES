"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {Interface}=require("ethers");
const {scoredAccountsFromLogs,rankCandidates,allocatePrizes,leafHash,buildMerkleTree,verifyProof,validateScanRange,normalizeScanRange,PRIZE_SCHEDULE_BPS,MAX_WINNERS,RANKING_SCALE}=require("./ranking-indexer");

test("ranking score scan discovers only accounts with accrued production or theft score",()=>{
 const iface=new Interface(["event ScoreAccrued(address indexed account,uint256 amount,uint256 totalScore)"]);
 const accounts=[
  "0x0000000000000000000000000000000000000001",
  "0x0000000000000000000000000000000000000002",
  "0x0000000000000000000000000000000000000003"
 ];
 const logs=[
  iface.encodeEventLog(iface.getEvent("ScoreAccrued"),[accounts[0],10,10]),
  iface.encodeEventLog(iface.getEvent("ScoreAccrued"),[accounts[1],5,5]),
  iface.encodeEventLog(iface.getEvent("ScoreAccrued"),[accounts[0],2,12]),
  iface.encodeEventLog(iface.getEvent("ScoreAccrued"),[accounts[2],7,7])
 ].map(log=>({topics:log.topics,data:log.data}));
 assert.deepEqual(scoredAccountsFromLogs(logs),accounts);
});

test("four tie-break variables order equal six-decimal ranking scores",()=>{
 const scale=RANKING_SCALE;
 const rows=[
  {account:"0x0000000000000000000000000000000000000001",score:10n*scale+1n,productionScore:9n*scale,theftScore:4n*scale,validTheftCount:3n,lastScoreAccruedAt:100n},
  {account:"0x0000000000000000000000000000000000000002",score:10n*scale+2n,productionScore:8n*scale,theftScore:3n*scale,validTheftCount:4n,lastScoreAccruedAt:200n},
  {account:"0x0000000000000000000000000000000000000003",score:10n*scale+3n,productionScore:7n*scale,theftScore:2n*scale,validTheftCount:1n,lastScoreAccruedAt:300n}
 ];
 const ranked=rankCandidates(rows);
 assert.deepEqual(ranked.map(row=>row.account),rows.map(row=>row.account));
 assert.deepEqual(ranked.map(row=>row.tieBreakPoints),[3,1,0]);
});

test("a zero-WLD prize pool produces no Merkle prize winners",()=>{
 const ranked=[{account:"0x0000000000000000000000000000000000000001",score:100n}];
 assert.deepEqual(allocatePrizes(ranked,0n),[]);
});

test("100-position prize schedule matches the configured table and pays all 100 occupied ranks",()=>{
 assert.equal(MAX_WINNERS,100);
 assert.equal(PRIZE_SCHEDULE_BPS.length,100);
 assert.equal(PRIZE_SCHEDULE_BPS.reduce((a,b)=>a+b,0),10000);
 const ranked=Array.from({length:100},(_,i)=>({account:"0x"+(i+1).toString(16).padStart(40,"0"),score:BigInt(1000-i)}));
 const winners=allocatePrizes(ranked,100000n);
 assert.equal(winners.length,100);
 assert.equal(winners[0].amount,15000n);
 assert.equal(winners[1].amount,10000n);
 assert.equal(winners[2].amount,7000n);
 assert.equal(winners[9].amount,1500n);
 assert.equal(winners[10].amount,1000n);
 assert.equal(winners[30].amount,500n);
 assert.equal(winners[50].amount,330n);
 assert.equal(winners[99].amount,330n);
 assert.equal(winners.reduce((sum,row)=>sum+row.amount,0n),100000n);
 assert.deepEqual(winners.map(row=>row.rank),Array.from({length:100},(_,i)=>i+1));
});

test("vacant top-100 prize weights are normalized proportionally among actual winners",()=>{
 const ranked=Array.from({length:10},(_,i)=>({account:"0x"+(i+1).toString(16).padStart(40,"0"),score:BigInt(1000-i)}));
 const winners=allocatePrizes(ranked,100000n);
 assert.equal(winners.length,10);
 // Normalize the first ten published weights (5,350 BPS) to distribute the full pool.
 assert.equal(winners[0].amount,28038n);
 assert.equal(winners[1].amount,18692n);
 assert.equal(winners[9].amount,2803n);
 assert.equal(winners.reduce((sum,row)=>sum+row.amount,0n),100000n);
 assert.equal(winners[0].rank,1);
 assert.equal(winners[9].rank,10);
});

test("equal primary scores are assigned consecutive ranks after tie-break ordering",()=>{
 const ranked=rankCandidates([
  {account:"0x0000000000000000000000000000000000000001",score:5n*RANKING_SCALE,productionScore:9n*RANKING_SCALE,theftScore:1n,validTheftCount:1n,lastScoreAccruedAt:100n},
  {account:"0x0000000000000000000000000000000000000002",score:5n*RANKING_SCALE,productionScore:8n*RANKING_SCALE,theftScore:2n,validTheftCount:3n,lastScoreAccruedAt:200n}
 ]);
 const winners=allocatePrizes(ranked,10000n);
 assert.deepEqual(winners.map(row=>row.rank),[1,2]);
 assert.notEqual(winners[0].amount,winners[1].amount);
});

test("105-way cutoff tie is deterministic and allocates exactly the top 100",()=>{
 const rows=Array.from({length:105},(_,i)=>({
  account:"0x"+(i+1).toString(16).padStart(40,"0"),
  score:50n*RANKING_SCALE,
  productionScore:30n*RANKING_SCALE,
  theftScore:20n*RANKING_SCALE,
  validTheftCount:4n,
  lastScoreAccruedAt:123n
 })).reverse();
 const ranked=rankCandidates(rows);
 const winners=allocatePrizes(ranked,100000n);
 assert.equal(ranked.length,105);
 assert.equal(winners.length,100);
 assert.equal(winners[0].account,"0x"+(1).toString(16).padStart(40,"0"));
 assert.equal(winners[99].account,"0x"+(100).toString(16).padStart(40,"0"));
 assert.deepEqual(winners.map(row=>row.rank),Array.from({length:100},(_,i)=>i+1));
 assert.equal(winners.reduce((sum,row)=>sum+row.amount,0n),100000n);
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
