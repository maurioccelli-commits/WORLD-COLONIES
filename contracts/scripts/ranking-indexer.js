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
  "function eligibleBalanceOf(address) view returns (uint256)",
  "event EligibleMint(address indexed account,uint256 amount)",
  "event EligibleMoved(address indexed from,address indexed to,uint256 amount)",
  "event EligibilityConsumed(address indexed account,uint256 amount,uint256 remaining)",
  "event CombatCostBurned(address indexed account,uint256 amount,uint256 eligibleConsumed)"
];
const LAND_ABI = ["function landCountOf(address) view returns (uint256)"];
const VAULT_ABI = ["function prizePool(uint256) view returns (uint256)"];
const EVENT_IFACE = new Interface(TOKEN_ABI);
const ELIGIBILITY_TOPICS = ["EligibleMint","EligibleMoved","EligibilityConsumed","CombatCostBurned"].map(name=>EVENT_IFACE.getEvent(name).topicHash);
const ABI = AbiCoder.defaultAbiCoder();
const PRIZE_SCHEDULE_BPS = [
  2000,1500,1000,800,700,600,500,400,300,200,
  150,150,150,150,150,150,150,150,150,150,
  50,50,50,50,50,50,50,50,50,50
];
const BPS = 10000n;

function addAddress(set, value) {
  if (value && /^0x[0-9a-fA-F]{40}$/.test(value) && !/^0x0{40}$/i.test(value)) {
    set.add(value.toLowerCase());
  }
}

function eligibleAccountsFromLogs(logs) {
  const accounts = new Set();
  for (const log of logs) {
    let event;
    try { event = EVENT_IFACE.parseLog(log); } catch { continue; }
    if (!event) continue;
    if (event.name === "EligibleMint" || event.name === "EligibilityConsumed" || event.name === "CombatCostBurned") {
      addAddress(accounts, event.args.account);
    } else if (event.name === "EligibleMoved") {
      addAddress(accounts, event.args.from);
      addAddress(accounts, event.args.to);
    }
  }
  return [...accounts].sort();
}

function allocatePrizes(ranked, prizePool, schedule = PRIZE_SCHEDULE_BPS) {
  const pool = BigInt(prizePool);
  if (pool < 0n || schedule.length !== 30 || schedule.reduce((a,b)=>a+b,0) !== 10000) {
    throw new Error("Invalid prize pool or prize schedule.");
  }
  if (ranked.length === 0) return [];
  const cutoffIndex = Math.min(ranked.length, 30) - 1;
  const cutoffScore = BigInt(ranked[cutoffIndex].score);
  const winners = ranked.filter(entry => BigInt(entry.score) >= cutoffScore);

  let start = 0;
  while (start < winners.length) {
    let end = start + 1;
    while (end < winners.length && BigInt(winners[end].score) === BigInt(winners[start].score)) end++;
    let sharesBefore = 0n;
    let sharesAfter = 0n;
    for (let i=0;i<Math.min(start,30);i++) sharesBefore += BigInt(schedule[i]);
    sharesAfter = sharesBefore;
    for (let i=start;i<Math.min(end,30);i++) sharesAfter += BigInt(schedule[i]);
    const groupBudget = pool * sharesAfter / BPS - pool * sharesBefore / BPS;
    const groupSize = BigInt(end-start);
    const perWinner = groupBudget / groupSize;
    for (let i=start;i<end;i++) {
      // Tied wallets receive the same whole-unit share. Any indivisible remainder stays in the vault.
      winners[i].amount = perWinner;
      winners[i].rank = i + 1;
    }
    start = end;
  }
  const allocated = winners.reduce((sum,entry)=>sum+BigInt(entry.amount),0n);
  if (allocated > pool) throw new Error(`Prize allocation exceeds pool: expected at most ${pool}, got ${allocated}`);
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
  if(!(await token.productionFinalized())) throw new Error("Production must be finalized before ranking snapshot.");
  const snapshotBlock=requestedSnapshotBlock===undefined?await provider.getBlockNumber():Number(requestedSnapshotBlock);
  const {fromBlock:scanStart,chunkSize:scanChunkSize}=normalizeScanRange(fromBlock,snapshotBlock,chunkSize);
  if(snapshotBlock>await provider.getBlockNumber()) throw new Error("Requested snapshot block is in the future.");
  const prizePool=await vault.prizePool(seasonId);

  const accounts=new Set();
  for(let start=scanStart;start<=snapshotBlock;start+=scanChunkSize) {
    const end=Math.min(snapshotBlock,start+scanChunkSize-1);
    const logs=await provider.getLogs({address:season.token,fromBlock:start,toBlock:end,topics:[ELIGIBILITY_TOPICS]});
    for(const account of eligibleAccountsFromLogs(logs)) accounts.add(account);
  }
  const candidates=[...accounts].sort();
  const rows=await queryInBatches(candidates,40,async account=>{
    const [score,landCount]=await Promise.all([
      token.eligibleBalanceOf(account,{blockTag:snapshotBlock}),
      land.landCountOf(account,{blockTag:snapshotBlock})
    ]);
    return {account,score:BigInt(score),landCount:BigInt(landCount)};
  });
  const ranked=rows
    .filter(row=>row.score>0n&&row.landCount>0n)
    .sort((a,b)=>a.score===b.score?(a.account<b.account?-1:a.account>b.account?1:0):(a.score>b.score?-1:1))
    .map(row=>({account:row.account,score:row.score}));
  if(!ranked.length) {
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
    account:entry.account,score:entry.score.toString(),rank:entry.rank,amount:entry.amount.toString(),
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

async function buildLiveRanking({provider,seasonManagerAddress,seasonId,fromBlock=0,chunkSize=10000,limit=30,candidateAccounts}) {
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
      const logs=await provider.getLogs({address:season.token,fromBlock:start,toBlock:end,topics:[ELIGIBILITY_TOPICS]});
      for(const account of eligibleAccountsFromLogs(logs)) accounts.add(account);
    }
  }
  const rows=await queryInBatches([...accounts],40,async account=>{
    const [score,landCount]=await Promise.all([
      token.eligibleBalanceOf(account,{blockTag:snapshotBlock}),
      land.landCountOf(account,{blockTag:snapshotBlock})
    ]);
    return {account,score:BigInt(score),landCount:BigInt(landCount)};
  });
  const ranked=rows.filter(row=>row.score>0n&&row.landCount>0n)
    .sort((a,b)=>a.score===b.score?(a.account<b.account?-1:a.account>b.account?1:0):(a.score>b.score?-1:1));
  return {
    schema:"world-colonies.live-ranking.v1",
    seasonId:Number(seasonId),snapshotBlock,
    productionFinalized:await token.productionFinalized(),
    entries:ranked.slice(0,Math.max(1,Math.min(100,Number(limit)))).map((row,index)=>({
      account:row.account,score:row.score.toString(),rank:index+1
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
  fs.writeFileSync(output,JSON.stringify(snapshot,null,2)+"\\n",{flag:"wx"});
  process.stdout.write(JSON.stringify({output,root:snapshot.root,winnerCount:snapshot.winnerCount,snapshotBlock:snapshot.snapshotBlock,totalAllocated:snapshot.totalAllocated})+"\\n");
}

if(require.main===module) main().catch(error=>{console.error(error);process.exitCode=1;});

module.exports={eligibleAccountsFromLogs,allocatePrizes,leafHash,buildMerkleTree,verifyProof,validateScanRange,normalizeScanRange,buildSeasonSnapshot,buildLiveRanking,ELIGIBILITY_TOPICS,PRIZE_SCHEDULE_BPS};
