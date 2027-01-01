"use strict";

const http=require("node:http");
const {JsonRpcProvider,Contract}=require("ethers");
const {buildSeasonSnapshot,buildLiveRanking,scoredAccountsFromLogs,SCORE_TOPICS}=require("./ranking-indexer");
const {createRankingStore}=require("./ranking-indexer-store");

const RPC_URL=process.env.RPC_URL;
const MANAGER_ADDRESS=process.env.SEASON_MANAGER_ADDRESS;
const DEFAULT_FROM_BLOCK=Number(process.env.DEPLOYMENT_BLOCK||0);
const PORT=Number(process.env.PORT||10000);
const ALLOWED_ORIGIN=process.env.ALLOWED_ORIGIN||"*";
const CACHE_TTL_MS=Number(process.env.RANKING_CACHE_TTL_MS||15000);
const INDEXER_CONFIRMATIONS=Number(process.env.INDEXER_CONFIRMATIONS||6);
const candidateIndexes=new Map();
const indexerLocks=new Map();
if(process.env.NODE_ENV==="production"&&!process.env.DATABASE_URL) {
 throw new Error("DATABASE_URL is required in production; refusing to start with volatile ranking state.");
}
const rankingStore=process.env.DATABASE_URL?createRankingStore({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_SSL||"require"}):null;
const MANAGER_ABI=[
 "function prizeVaultForSeason(uint256) view returns(address)",
 "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
 "function isModuleOperational(uint256,uint8) view returns(bool)"
];
const VAULT_ABI=[
 "function rootPublished(uint256) view returns(bool)",
 "function seasonFinalized(uint256) view returns(bool)",
 "function merkleRoot(uint256) view returns(bytes32)",
 "function snapshotBlock(uint256) view returns(uint256)"
];

if(!RPC_URL||!MANAGER_ADDRESS||!/^0x[0-9a-fA-F]{40}$/.test(MANAGER_ADDRESS)) {
 throw new Error("RPC_URL and a valid SEASON_MANAGER_ADDRESS are required.");
}
const provider=new JsonRpcProvider(RPC_URL);
const manager=new Contract(MANAGER_ADDRESS,MANAGER_ABI,provider);
const cache=new Map();
const rate=new Map();

function send(res,status,payload) {
 res.writeHead(status,{
  "content-type":"application/json; charset=utf-8",
  "access-control-allow-origin":ALLOWED_ORIGIN,
  "access-control-allow-methods":"GET,OPTIONS",
  "access-control-allow-headers":"content-type",
  "cache-control":"no-store",
  "x-content-type-options":"nosniff"
 });
 res.end(JSON.stringify(payload));
}
function fromBlockFor(seasonId) {
 const configured=process.env["DEPLOYMENT_BLOCK_"+seasonId];
 return configured===undefined?DEFAULT_FROM_BLOCK:Number(configured);
}
function rateAllowed(ip) {
 const now=Date.now(),entry=rate.get(ip)||{start:now,count:0};
 if(now-entry.start>60000){entry.start=now;entry.count=0}
 entry.count++;rate.set(ip,entry);
 return entry.count<=60;
}
async function getFinalSnapshot(seasonId) {
 const vaultAddress=await manager.prizeVaultForSeason(seasonId);
 if(!vaultAddress||/^0x0{40}$/i.test(vaultAddress))throw Object.assign(new Error("Prize vault is not configured."),{status:409});
 const vault=new Contract(vaultAddress,VAULT_ABI,provider);
 const [published,finalized,root,snapshotBlock]=await Promise.all([
  vault.rootPublished(seasonId),vault.seasonFinalized(seasonId),vault.merkleRoot(seasonId),vault.snapshotBlock(seasonId)
 ]);
 if(!published)throw Object.assign(new Error("Final Merkle root has not been published."),{status:409});
 // A cancelled and republished root must never reuse the previous root's cached snapshot.
 const key="final:"+seasonId+":"+root.toLowerCase()+":"+snapshotBlock.toString();
 const existing=cache.get(key);
 if(existing&&Date.now()-existing.at<CACHE_TTL_MS) {
  return {...existing.value,seasonFinalized:finalized,merkleRoot:root};
 }
 const snapshot=await buildSeasonSnapshot({
  provider,seasonManagerAddress:MANAGER_ADDRESS,seasonId,
  fromBlock:fromBlockFor(seasonId),snapshotBlock:Number(snapshotBlock)
 });
 if(snapshot.root.toLowerCase()!==root.toLowerCase()) {
  throw Object.assign(new Error("Rebuilt ranking does not match the on-chain Merkle root."),{status:503});
 }
 const value={...snapshot,seasonFinalized:finalized,merkleRoot:root};
 cache.set(key,{at:Date.now(),value});
 return value;
}
async function withSeasonIndexLock(key, task) {
 const previous=indexerLocks.get(key)||Promise.resolve();
 let release;
 const current=new Promise(resolve=>{release=resolve});
 indexerLocks.set(key,current);
 await previous;
 try { return await task(); }
 finally {
  release();
  if(indexerLocks.get(key)===current) indexerLocks.delete(key);
 }
}

async function updateCandidateIndex(seasonId,tokenAddress,fromBlock,toBlock,chainId) {
 return withSeasonIndexLock(String(chainId)+":"+MANAGER_ADDRESS.toLowerCase()+":"+seasonId,async()=>{
  return updateCandidateIndexUnlocked(seasonId,tokenAddress,fromBlock,toBlock,chainId);
 });
}

async function updateCandidateIndexUnlocked(seasonId,tokenAddress,fromBlock,toBlock,chainId) {
 if(rankingStore) {
  const state=await rankingStore.loadSeason({
   chainId,managerAddress:MANAGER_ADDRESS,seasonId,tokenAddress,fromBlock
  });
  if(state.cursor>Number(fromBlock)&&state.lastBlockHash) {
   const previous=await provider.getBlock(state.cursor-1);
   if(!previous||previous.hash.toLowerCase()!==state.lastBlockHash.toLowerCase()) {
    // Candidate rows do not track individual event blocks. Rebuild from
    // deployment so a reorg cannot retain orphaned-chain candidates.
    const rewindTo=Number(fromBlock);
    await rankingStore.rewindSeason({chainId,managerAddress:MANAGER_ADDRESS,seasonId,cursor:rewindTo});
    state.cursor=rewindTo;
   }
  }
  for(let start=state.cursor;start<=toBlock;start+=10000) {
   const end=Math.min(toBlock,start+9999);
   const logs=await provider.getLogs({address:tokenAddress,fromBlock:start,toBlock:end,topics:[SCORE_TOPICS]});
   const accounts=scoredAccountsFromLogs(logs);
   const block=await provider.getBlock(end);
   if(!block?.hash)throw new Error("Unable to verify the last block hash; refusing to advance the persistent indexer cursor.");
   await rankingStore.saveChunk({
    chainId,managerAddress:MANAGER_ADDRESS,seasonId,accounts,cursor:end+1,
    blockHash:block?.hash||null
   });
  }
  return rankingStore.getCandidates({chainId,managerAddress:MANAGER_ADDRESS,seasonId});
 }
 let state=candidateIndexes.get(seasonId);
 if(!state||state.tokenAddress.toLowerCase()!==tokenAddress.toLowerCase()) {
  state={tokenAddress,cursor:Number(fromBlock),accounts:new Set()};
  candidateIndexes.set(seasonId,state);
 }
 for(let start=state.cursor;start<=toBlock;start+=10000) {
  const end=Math.min(toBlock,start+9999);
  const logs=await provider.getLogs({address:tokenAddress,fromBlock:start,toBlock:end,topics:[SCORE_TOPICS]});
  for(const account of scoredAccountsFromLogs(logs))state.accounts.add(account);
  state.cursor=end+1;
 }
 return [...state.accounts];
}

async function getRanking(seasonId) {
 if(!(await manager.isModuleOperational(seasonId,5)))throw Object.assign(new Error("External ranking module is paused."),{status:503});
 const vaultAddress=await manager.prizeVaultForSeason(seasonId);
 if(vaultAddress&&vaultAddress!=="0x0000000000000000000000000000000000000000") {
  const vault=new Contract(vaultAddress,VAULT_ABI,provider);
  if(await vault.rootPublished(seasonId)) {
   const snapshot=await getFinalSnapshot(seasonId);
   return {
    seasonId,mode:"merkle-final",finalized:snapshot.seasonFinalized,
    snapshotBlock:snapshot.snapshotBlock,root:snapshot.root,
    winnerCount:snapshot.winnerCount,
    entries:snapshot.entries.map(({account,score,score6,productionScore6,theftScore6,validTheftCount,lastScoreAccruedAt,tieBreakPoints,rank,amount,proof})=>({account,score,score6,productionScore6,theftScore6,validTheftCount,lastScoreAccruedAt,tieBreakPoints,rank,amount,proof}))
   };
  }
 }
 const key="live:"+seasonId,existing=cache.get(key);
 if(existing&&Date.now()-existing.at<CACHE_TTL_MS)return existing.value;
 const [season,latestBlock]=await Promise.all([manager.seasons(seasonId),provider.getBlockNumber()]);
 const fromBlock=fromBlockFor(seasonId),toBlock=Math.max(fromBlock,latestBlock-INDEXER_CONFIRMATIONS);
 const network=await provider.getNetwork();
 const candidates=await updateCandidateIndex(seasonId,season.token,fromBlock,toBlock,network.chainId.toString());
 const live=await buildLiveRanking({
  provider,seasonManagerAddress:MANAGER_ADDRESS,seasonId,
  fromBlock,limit:100,candidateAccounts:candidates
 });
 const value={...live,mode:"live",finalized:false};
 cache.set(key,{at:Date.now(),value});
 return value;
}

const server=http.createServer(async(req,res)=>{
 if(req.method==="OPTIONS"){send(res,204,{});return}
 if(req.method!=="GET"){send(res,405,{error:"Method not allowed"});return}
 const ip=req.socket.remoteAddress||"unknown";
 if(!rateAllowed(ip)){send(res,429,{error:"Rate limit exceeded"});return}
 try{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/health"){
   const network=await provider.getNetwork();
   if(rankingStore)await rankingStore.healthCheck();
   send(res,200,{ok:true,chainId:network.chainId.toString(),database:rankingStore?"connected":"memory-only"});return;
  }
  const rankingMatch=url.pathname.match(/^\/api\/seasons\/(\d+)\/ranking$/);
  if(rankingMatch){
   const seasonId=Number(rankingMatch[1]);
   if(!Number.isSafeInteger(seasonId)||seasonId<1)throw Object.assign(new Error("Invalid season ID."),{status:400});
   send(res,200,await getRanking(seasonId));return;
  }
  const proofMatch=url.pathname.match(/^\/api\/seasons\/(\d+)\/proof\/(0x[0-9a-fA-F]{40})$/);
  if(proofMatch){
   const seasonId=Number(proofMatch[1]),account=proofMatch[2].toLowerCase();
   if(!Number.isSafeInteger(seasonId)||seasonId<1)throw Object.assign(new Error("Invalid season ID."),{status:400});
   const snapshot=await getFinalSnapshot(seasonId);
   if(!snapshot.seasonFinalized)throw Object.assign(new Error("Prize claims are not enabled until season finality."),{status:409});
   const entry=snapshot.entries.find(row=>row.account.toLowerCase()===account);
   if(!entry)throw Object.assign(new Error("This wallet has no allocation in the finalized Merkle root."),{status:404});
   send(res,200,{seasonId,root:snapshot.root,score:entry.score,rank:entry.rank,amount:entry.amount,proof:entry.proof});return;
  }
  send(res,404,{error:"Not found"});
 }catch(error){
  send(res,error.status||500,{error:error.message||"Internal indexer error"});
 }
});

async function start(){
 if(!Number.isSafeInteger(PORT)||PORT<1||PORT>65535)throw new Error("PORT must be a valid TCP port.");
 if(process.env.NODE_ENV==="production"&&(typeof process.env.DEPLOYMENT_BLOCK!=="string"||process.env.DEPLOYMENT_BLOCK.trim()==="")) {
  throw new Error("DEPLOYMENT_BLOCK is required in production; refusing to scan from block zero.");
 }
 if(!Number.isSafeInteger(DEFAULT_FROM_BLOCK)||DEFAULT_FROM_BLOCK<0)throw new Error("DEPLOYMENT_BLOCK must be a non-negative safe integer.");
 for(const [name,value] of Object.entries(process.env)) {
  if(/^DEPLOYMENT_BLOCK_\d+$/.test(name)) {
   const block=Number(value);
   if(!Number.isSafeInteger(block)||block<0)throw new Error(`${name} must be a non-negative safe integer.`);
  }
 }
 if(process.env.NODE_ENV==="production"&&(!process.env.ALLOWED_ORIGIN||ALLOWED_ORIGIN==="*")) {
  throw new Error("ALLOWED_ORIGIN must be set to the exact Mini App origin in production; wildcard CORS is forbidden.");
 }
 const network=await provider.getNetwork();
 if(process.env.NODE_ENV==="production"&&network.chainId!==480n) {
  throw new Error(`Wrong RPC chain ID: expected World Chain Mainnet 480, received ${network.chainId}.`);
 }
 const managerCode=await provider.getCode(MANAGER_ADDRESS);
 if(managerCode==="0x")throw new Error("SEASON_MANAGER_ADDRESS has no contract code on the configured RPC.");
 if(rankingStore)await rankingStore.initialize();
 server.listen(PORT,"0.0.0.0",()=>process.stdout.write("WORLD COLONIES ranking indexer listening on "+PORT+"\n"));
}
start().catch(error=>{console.error("Ranking indexer startup failed:",error);process.exit(1)});
process.on("SIGTERM",()=>{server.close(async()=>{await provider.destroy();if(rankingStore)await rankingStore.close();process.exit(0)})});
