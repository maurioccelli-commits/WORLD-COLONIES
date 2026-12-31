#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { JsonRpcProvider, Contract, Interface, AbiCoder, keccak256, concat, getBytes, hexlify } = require("ethers");

const MANAGER_ABI = [
  "function seasons(uint256) view returns (address token,uint64 startTime,uint64 endTime)",
  "function seasonLandNFT(uint256) view returns (address)",
  "function prizeVaultForSeason(uint256) view returns (address)"
];
const TOKEN_ABI = [
  "function productionFinalized() view returns (bool)",
  "function rankingScoreOf(address) view returns (uint256)",
  "function productionScoreOf(address) view returns (uint256)",
  "function theftScoreOf(address) view returns (uint256)",
  "function validTheftCountOf(address) view returns (uint256)",
  "function lastScoreAccruedAt(address) view returns (uint64)",
  "event ScoreAccrued(address indexed account,uint256 amount,uint256 totalScore)"
];
const LAND_ABI = ["function purchasedLandCountOf(address) view returns (uint256)"];
const VAULT_ABI = ["function prizePool(uint256) view returns (uint256)"];
const EVENT_IFACE = new Interface(TOKEN_ABI);
const SCORE_TOPICS = ["ScoreAccrued"].map(name=>EVENT_IFACE.getEvent(name).topicHash);
const ABI = AbiCoder.defaultAbiCoder();
const MAX_WINNERS = 100;
const RANKING_SCALE = 10n ** 12n; // CLY has 18 decimals; ranking comparisons use six.
const PRIZE_SCHEDULE_BPS = [
  1500,1000,700,500,400,350,300,250,200,150,
  ...Array(20).fill(100),
  ...Array(20).fill(50),
  ...Array(50).fill(33)
];
const BPS = 10000n;

function addAddress(set, value) {
  if (value && /^0x[0-9a-fA-F]{40}$/.test(value) && !/^0x0{40}$/i.test(value)) {
    set.add(value.toLowerCase());
  }
}

function scoredAccountsFromLogs(logs) {
  const accounts = new Set();
  for (const log of logs) {
    let event;
    try { event = EVENT_IFACE.parseLog(log); } catch { continue; }
    if (event?.name === "ScoreAccrued") addAddress(accounts, event.args.account);
  }
  return [...accounts].sort();
}

function compareTieMetrics(a, b) {
  if (a.tieBreakPoints !== b.tieBreakPoints) return b.tieBreakPoints - a.tieBreakPoints;
  const aProduction = BigInt(a.productionScore) / RANKING_SCALE;
  const bProduction = BigInt(b.productionScore) / RANKING_SCALE;
  if (aProduction !== bProduction) return aProduction > bProduction ? -1 : 1;
  const aTheft = BigInt(a.theftScore) / RANKING_SCALE;
  const bTheft = BigInt(b.theftScore) / RANKING_SCALE;
  if (aTheft !== bTheft) return aTheft > bTheft ? -1 : 1;
  if (BigInt(a.validTheftCount) !== BigInt(b.validTheftCount)) {
    return BigInt(a.validTheftCount) > BigInt(b.validTheftCount) ? -1 : 1;
  }
  if (BigInt(a.lastScoreAccruedAt) !== BigInt(b.lastScoreAccruedAt)) {
    return BigInt(a.lastScoreAccruedAt) < BigInt(b.lastScoreAccruedAt) ? -1 : 1;
  }
  return a.account.toLowerCase() < b.account.toLowerCase() ? -1
    : a.account.toLowerCase() > b.account.toLowerCase() ? 1 : 0;
}

function rankCandidates(rows) {
  const byScore = [...rows].sort((a,b) => {
    const as = BigInt(a.score) / RANKING_SCALE;
    const bs = BigInt(b.score) / RANKING_SCALE;
    return as === bs ? 0 : as > bs ? -1 : 1;
  });
  const output = [];
  for (let start = 0; start < byScore.length;) {
    let end = start + 1;
    const score6 = BigInt(byScore[start].score) / RANKING_SCALE;
    while (end < byScore.length && BigInt(byScore[end].score) / RANKING_SCALE === score6) end++;
    const group = byScore.slice(start,end).map(row => ({...row,tieBreakPoints:0}));
    if (group.length > 1) {
      const metrics = [
        { value: row => BigInt(row.productionScore) / RANKING_SCALE, higher: true },
        { value: row => BigInt(row.theftScore) / RANKING_SCALE, higher: true },
        { value: row => BigInt(row.validTheftCount), higher: true },
        { value: row => BigInt(row.lastScoreAccruedAt), higher: false }
      ];
      for (const metric of metrics) {
        const values = group.map(metric.value);
        const best = values.reduce((current,value) =>
          metric.higher ? (value > current ? value : current) : (value < current ? value : current)
        );
        for (let i=0;i<group.length;i++) if (values[i] === best) group[i].tieBreakPoints++;
      }
      group.sort(compareTieMetrics);
    }
    output.push(...group);
    start=end;
  }
  return output;
}

function allocatePrizes(ranked, prizePool, schedule = PRIZE_SCHEDULE_BPS) {
  const pool = BigInt(prizePool);
  if (pool < 0n || schedule.length !== MAX_WINNERS || schedule.reduce((a,b)=>a+b,0) !== Number(BPS)) {
    throw new Error("Invalid prize pool or prize schedule.");
  }
  // A zero-WLD pool has no claimable prize allocations, even if live ranking has participants.
  if (pool === 0n) return [];
  const winners = ranked.slice(0,MAX_WINNERS).map(row=>({...row}));
  if (winners.length === 0) return [];
  const occupiedWeight = schedule.slice(0,winners.length).reduce((sum,bps)=>sum+BigInt(bps),0n);
  const undistributedWeight = BPS - occupiedWeight;
  const denominator = BPS * BigInt(winners.length);
  for (let i=0;i<winners.length;i++) {
    // Vacant prize positions are redistributed equally across the actual winners.
    const effectiveWeight = BigInt(schedule[i]) * BigInt(winners.length) + undistributedWeight;
    winners[i].amount = pool * effectiveWeight / denominator;
    winners[i].rank = i + 1;
  }
  let allocated = winners.reduce((sum,entry)=>sum+BigInt(entry.amount),0n);
  if (allocated > pool) throw new Error(`Prize allocation exceeds pool: expected at most ${pool}, got ${allocated}`);
  // Distribute indivisible token-unit residue deterministically to the highest-ranked winners.
  let remainder = pool - allocated;
  if (remainder > BigInt(winners.length)) throw new Error("Prize allocation rounding residue exceeds winner count.");
  for (let i=0; remainder > 0n; i++,remainder--) winners[i].amount += 1n;
  allocated = winners.reduce((sum,entry)=>sum+BigInt(entry.amount),0n);
  if (allocated !== pool) throw new Error("Prize allocation must distribute the complete prize pool.");
  return winners;
}

function hashPair(a,b) {
  const left = a.toLowerCase() < b.toLowerCase() ? a : b;
  const right = left === a ? b : a;
  return keccak256(concat([left,right]));
}

function leafHash(seasonId, snapshotBlock, account, score, rank, amount) {
  return keccak256(ABI.encode(
    ["uint256","uint256","address","uint256","uint256","uint256"],
    [BigInt(seasonId),BigInt(snapshotBlock),account,BigInt(score),BigInt(rank),BigInt(amount)]
  ));
}

function buildMerkleTree(leaves) {
  if (!leaves.length) throw new Error("Cannot build a Merkle tree without winners.");
  const layers = [leaves.map(value=>value.toLowerCase())];
  while (layers[layers.length-1].length > 1) {
    const current = layers[layers.length-1], next = [];
    for (let i=0;i<current.length;i+=2) {
      next.push(i+1<current.length ? hashPair(current[i],current[i+1]) : current[i]);
    }
    layers.push(next);
  }
  const proofs = leaves.map((_,index)=>{
    const proof=[];let cursor=index;
    for(let layer=0;layer<layers.length-1;layer++){
      const sibling=cursor^1;
      if(sibling<layers[layer].length)proof.push(layers[layer][sibling]);
      cursor=Math.floor(cursor/2);
    }
    return proof;
  });
  return {root:layers[layers.length-1][0],proofs,layers};
}

function verifyProof(leaf, proof, root) {
  let hash=leaf;
  for(const sibling of proof) hash=hashPair(hash,sibling);
  return hash.toLowerCase()===root.toLowerCase();
}

async function queryInBatches(items, batchSize, fn) {
  const output=[];
  for(let i=0;i<items.length;i+=batchSize) {
    const batch=items.slice(i,i+batchSize);
    output.push(...await Promise.all(batch.map(fn)));
  }
  return output;
}

function validateScanRange(fromBlock, snapshotBlock, chunkSize = 10000) {
  if (!Number.isSafeInteger(fromBlock) || fromBlock < 0) {
    throw new Error("Deployment block must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(snapshotBlock) || snapshotBlock < 0) {
    throw new Error("Snapshot block must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
    throw new Error("Log scan chunk size must be a positive safe integer.");
  }
  if (fromBlock > snapshotBlock) {
    throw new Error("Deployment block is after the requested snapshot block.");
  }
}

function normalizeScanRange(fromBlock, snapshotBlock, chunkSize = 10000) {
  const normalizedFromBlock = Number(fromBlock);
  const normalizedChunkSize = Number(chunkSize);
  validateScanRange(normalizedFromBlock, snapshotBlock, normalizedChunkSize);
  return { fromBlock: normalizedFromBlock, chunkSize: normalizedChunkSize };
}

async function buildSeasonSnapshot({provider,seasonManagerAddress,seasonId,fromBlock=0,chunkSize=10000,snapshotBlock:requestedSnapshotBlock}) {
  const manager=new Contract(seasonManagerAddress,MANAGER_ABI,provider);
  const [season,landAddress,vaultAddress]=await Promise.all([
    manager.seasons(seasonId),manager.seasonLandNFT(seasonId),manager.prizeVaultForSeason(seasonId)
  ]);
  if(!season.token||/^0x0{40}$/i.test(season.token)||!landAddress||/^0x0{40}$/i.test(landAddress)||!vaultAddress||/^0x0{40}$/i.test(vaultAddress)) {
    throw new Error("Season token, land NFT or prize vault is not configured.");
  }
  const token=new Contract(season.token,TOKEN_ABI,provider);
  const land=new Contract(landAddress,LAND_ABI,provider);
  const vault=new Contract(vaultAddress,VAULT_ABI,provider);
  const snapshotBlock=requestedSnapshotBlock===undefined?await provider.getBlockNumber():Number(requestedSnapshotBlock);
  const {fromBlock:scanStart,chunkSize:scanChunkSize}=normalizeScanRange(fromBlock,snapshotBlock,chunkSize);
  const latestBlock=await provider.getBlockNumber();
  if(snapshotBlock>latestBlock) throw new Error("Requested snapshot block is in the future.");
  if(!(await token.productionFinalized({blockTag:snapshotBlock}))) {
    throw new Error("Production must be finalized at the requested snapshot block.");
  }
  const prizePool=await vault.prizePool(seasonId,{blockTag:snapshotBlock});

  const accounts=new Set();
  for(let start=scanStart;start<=snapshotBlock;start+=scanChunkSize) {
    const end=Math.min(snapshotBlock,start+scanChunkSize-1);
    const logs=await provider.getLogs({address:season.token,fromBlock:start,toBlock:end,topics:[SCORE_TOPICS]});
    for(const account of scoredAccountsFromLogs(logs)) accounts.add(account);
  }
  const candidates=[...accounts].sort();
  const rows=await queryInBatches(candidates,40,async account=>{
    const [score,purchasedLandCount,productionScore,theftScore,validTheftCount,lastScoreAccruedAt]=await Promise.all([
      token.rankingScoreOf(account,{blockTag:snapshotBlock}),
      land.purchasedLandCountOf(account,{blockTag:snapshotBlock}),
      token.productionScoreOf(account,{blockTag:snapshotBlock}),
      token.theftScoreOf(account,{blockTag:snapshotBlock}),
      token.validTheftCountOf(account,{blockTag:snapshotBlock}),
      token.lastScoreAccruedAt(account,{blockTag:snapshotBlock})
    ]);
    return {
      account,score:BigInt(score),purchasedLandCount:BigInt(purchasedLandCount),
      productionScore:BigInt(productionScore),theftScore:BigInt(theftScore),
      validTheftCount:BigInt(validTheftCount),lastScoreAccruedAt:BigInt(lastScoreAccruedAt)
    };
  });
  const ranked=rankCandidates(rows
    .filter(row=>row.score/RANKING_SCALE>0n&&row.purchasedLandCount>0n));
  if(!ranked.length || BigInt(prizePool) === 0n) {
    return {
      schema:"world-colonies.merkle-ranking.v1",
      seasonId:Number(seasonId),chainId:(await provider.getNetwork()).chainId.toString(),
      snapshotBlock,token:season.token,landNFT:landAddress,prizeVault:vaultAddress,
      prizePool:prizePool.toString(),winnerCount:0,cutoffScore:"0",
      root:"0x"+"0".repeat(64),totalAllocated:"0",entries:[]
    };
  }
  const allocated=allocatePrizes(ranked,prizePool);
  const leaves=allocated.map(entry=>leafHash(seasonId,snapshotBlock,entry.account,entry.score,entry.rank,entry.amount));
  const tree=buildMerkleTree(leaves);
  const entries=allocated.map((entry,index)=>({
    account:entry.account,score:entry.score.toString(),
    score6:(entry.score/RANKING_SCALE).toString(),
    productionScore6:(entry.productionScore/RANKING_SCALE).toString(),
    theftScore6:(entry.theftScore/RANKING_SCALE).toString(),
    validTheftCount:entry.validTheftCount.toString(),
    lastScoreAccruedAt:entry.lastScoreAccruedAt.toString(),
    tieBreakPoints:entry.tieBreakPoints,rank:entry.rank,amount:entry.amount.toString(),
    leaf:leaves[index],proof:tree.proofs[index]
  }));
  return {
    schema:"world-colonies.merkle-ranking.v1",
    seasonId:Number(seasonId),chainId:(await provider.getNetwork()).chainId.toString(),
    snapshotBlock,token:season.token,landNFT:landAddress,prizeVault:vaultAddress,
    prizePool:prizePool.toString(),winnerCount:entries.length,
    cutoffScore:allocated[allocated.length-1].score.toString(),
    root:tree.root,totalAllocated:allocated.reduce((sum,e)=>sum+BigInt(e.amount),0n).toString(),
    entries
  };
}

async function buildLiveRanking({provider,seasonManagerAddress,seasonId,fromBlock=0,chunkSize=10000,limit=100,candidateAccounts}) {
  const manager=new Contract(seasonManagerAddress,MANAGER_ABI,provider);
  const [season,landAddress]=await Promise.all([manager.seasons(seasonId),manager.seasonLandNFT(seasonId)]);
  if(!season.token||/^0x0{40}$/i.test(season.token)||!landAddress||/^0x0{40}$/i.test(landAddress)) {
    throw new Error("Season token or land NFT is not configured.");
  }
  const token=new Contract(season.token,TOKEN_ABI,provider);
  const land=new Contract(landAddress,LAND_ABI,provider);
  const snapshotBlock=await provider.getBlockNumber();
  const {fromBlock:scanStart,chunkSize:scanChunkSize}=normalizeScanRange(fromBlock,snapshotBlock,chunkSize);
  const accounts=new Set(candidateAccounts||[]);
  if(!candidateAccounts) {
    for(let start=scanStart;start<=snapshotBlock;start+=scanChunkSize) {
      const end=Math.min(snapshotBlock,start+scanChunkSize-1);
      const logs=await provider.getLogs({address:season.token,fromBlock:start,toBlock:end,topics:[SCORE_TOPICS]});
      for(const account of scoredAccountsFromLogs(logs)) accounts.add(account);
    }
  }
  const rows=await queryInBatches([...accounts],40,async account=>{
    const [score,purchasedLandCount,productionScore,theftScore,validTheftCount,lastScoreAccruedAt]=await Promise.all([
      token.rankingScoreOf(account,{blockTag:snapshotBlock}),
      land.purchasedLandCountOf(account,{blockTag:snapshotBlock}),
      token.productionScoreOf(account,{blockTag:snapshotBlock}),
      token.theftScoreOf(account,{blockTag:snapshotBlock}),
      token.validTheftCountOf(account,{blockTag:snapshotBlock}),
      token.lastScoreAccruedAt(account,{blockTag:snapshotBlock})
    ]);
    return {
      account,score:BigInt(score),purchasedLandCount:BigInt(purchasedLandCount),
      productionScore:BigInt(productionScore),theftScore:BigInt(theftScore),
      validTheftCount:BigInt(validTheftCount),lastScoreAccruedAt:BigInt(lastScoreAccruedAt)
    };
  });
  const ranked=rankCandidates(rows.filter(row=>row.score/RANKING_SCALE>0n&&row.purchasedLandCount>0n));
  return {
    schema:"world-colonies.live-ranking.v1",
    seasonId:Number(seasonId),snapshotBlock,
    productionFinalized:await token.productionFinalized(),
    entries:ranked.slice(0,Math.max(1,Math.min(MAX_WINNERS,Number(limit)))).map((row,index)=>({
      account:row.account,score:row.score.toString(),
      score6:(row.score/RANKING_SCALE).toString(),
      tieBreakPoints:row.tieBreakPoints,rank:index+1
    }))
  };
}

async function main() {
  const required=["RPC_URL","SEASON_MANAGER_ADDRESS","SEASON_ID","FROM_BLOCK","OUTPUT_PATH"];
  for(const key of required) if(!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
  const provider=new JsonRpcProvider(process.env.RPC_URL);
  const snapshot=await buildSeasonSnapshot({
    provider,seasonManagerAddress:process.env.SEASON_MANAGER_ADDRESS,
    seasonId:BigInt(process.env.SEASON_ID),fromBlock:Number(process.env.FROM_BLOCK)
  });
  const output=path.resolve(process.env.OUTPUT_PATH);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.writeFileSync(output,JSON.stringify(snapshot,null,2)+"\n",{flag:"wx"});
  process.stdout.write(JSON.stringify({output,root:snapshot.root,winnerCount:snapshot.winnerCount,snapshotBlock:snapshot.snapshotBlock,totalAllocated:snapshot.totalAllocated})+"\n");
}

if(require.main===module) main().catch(error=>{console.error(error);process.exitCode=1;});

module.exports={scoredAccountsFromLogs,rankCandidates,allocatePrizes,leafHash,buildMerkleTree,verifyProof,validateScanRange,normalizeScanRange,buildSeasonSnapshot,buildLiveRanking,SCORE_TOPICS,PRIZE_SCHEDULE_BPS,MAX_WINNERS,RANKING_SCALE};
