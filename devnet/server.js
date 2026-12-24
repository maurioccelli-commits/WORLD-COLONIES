const express=require("express"),{spawn,spawnSync}=require("child_process"),fs=require("fs"),path=require("path"),crypto=require("crypto");
const app=express(),PORT=Number(process.env.PORT||10000),CONTRACTS=path.resolve(__dirname,"../contracts"),WEB=path.resolve(__dirname,"../web"),FILE="/tmp/devnet-deployment.json";
const CHAIN_ID=31338;
process.env.WORLD_COLONIES_DEVNET_CHAIN_ID=String(CHAIN_ID);
app.use((req,res,next)=>{res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("Access-Control-Allow-Methods","GET,POST,OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");if(req.method==="OPTIONS")return res.sendStatus(204);next();});
let ready=false,logs=[],rpc,bot;
function log(event,data={}){const row={ts:new Date().toISOString(),event,...data};logs.push(row);if(logs.length>500)logs.shift();console.log(JSON.stringify(row));}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitRpc(){for(let i=0;i<60;i++){try{const r=await fetch("http://127.0.0.1:8545",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_chainId",params:[]})});if((await r.json()).result==="0x"+CHAIN_ID.toString(16))return;}catch{}await sleep(1000);}throw Error("Hardhat RPC timeout");}
async function boot(){
 rpc=spawn("npx",["hardhat","node","--hostname","127.0.0.1","--port","8545"],{cwd:CONTRACTS,env:{...process.env,WORLD_COLONIES_DEVNET_CHAIN_ID:String(CHAIN_ID)}});
 rpc.stdout.on("data",b=>log("CHAIN",{message:b.toString().replace(/Private Key: 0x[a-fA-F0-9]{64}/g,"Private Key: [REDACTED TEST KEY]").trim().slice(0,900)}));rpc.stderr.on("data",b=>log("CHAIN_WARN",{message:b.toString().trim().slice(0,900)}));
 rpc.on("exit",code=>{ready=false;log("CHAIN_EXIT",{code});process.exit(1);});
 await waitRpc();log("CHAIN_READY",{chainId:CHAIN_ID});
 const d=spawnSync("npx",["hardhat","run","scripts/deploy-devnet.js","--network","localhost"],{cwd:CONTRACTS,encoding:"utf8",env:{...process.env,SEASON_START_DELAY_SECONDS:"30",LAND_PRICE_WLD:"1",TOKENS_PER_LAND_PER_HOUR:"10"}});
 if(d.stdout)log("DEPLOY_OUTPUT",{message:d.stdout.slice(-5000)});if(d.stderr)log("DEPLOY_STDERR",{message:d.stderr.slice(-2500)});
 if(d.status!==0||!fs.existsSync(FILE))throw Error("Devnet deployment failed");
 const a=JSON.parse(fs.readFileSync(FILE));log("CONTRACTS_DEPLOYED",{seasonId:a.seasonId,contracts:{wld:a.wld,seasonToken:a.seasonToken,seasonManager:a.seasonManager,landNFT:a.landNFT,landSale:a.landSale,avatarNFT:a.combatAvatarNFT,avatarSale:a.combatAvatarSale,production:a.productionEngine,combat:a.combatEngine,progression:a.landProgression,ranking:a.rankingEngine,prizeVault:a.prizeVault},bots:a.botAccounts.length});
 bot=spawn("npx",["hardhat","run","scripts/devnet-bots.js","--network","localhost"],{cwd:CONTRACTS});bot.stdout.on("data",b=>{for(const line of b.toString().trim().split("\n"))if(line)log("BOT",{message:line.slice(0,1400)});});bot.stderr.on("data",b=>log("BOT_ERROR",{message:b.toString().trim().slice(0,1400)}));bot.on("exit",code=>log("BOT_EXIT",{code}));
 ready=true;log("DEVNET_READY",{chainId:CHAIN_ID,botCount:a.botAccounts.length,statePersistence:"ephemeral",chainIdRotatesOnRestart:false});
}
app.get("/healthz",(_q,r)=>r.status(ready?200:503).json({ok:ready,chainId:CHAIN_ID}));
app.get("/api/status",(_q,r)=>r.json({ready,chainId:CHAIN_ID,logs:logs.slice(-100)}));
const {ethers}=require(path.join(CONTRACTS,"node_modules/ethers"));
const faucetCooldown=new Map();
app.post("/api/faucet",express.json({limit:"10kb"}),async(q,r)=>{
 if(!ready||!fs.existsSync(FILE))return r.status(503).json({error:"devnet_not_ready"});
 const address=q.body&&q.body.address;
 if(!ethers.isAddress(address||""))return r.status(400).json({error:"invalid_wallet_address"});
 const key=address.toLowerCase(),now=Date.now(),last=faucetCooldown.get(key)||0;
 if(now-last<30*60*1000)return r.status(429).json({error:"faucet_cooldown_30m"});
 try{
  const a=JSON.parse(fs.readFileSync(FILE,"utf8"));
  const provider=new ethers.JsonRpcProvider("http://127.0.0.1:8545");
  const signer=ethers.HDNodeWallet.fromPhrase("test test test test test test test test test test test junk").connect(provider);
  const gasTx=await signer.sendTransaction({to:address,value:ethers.parseEther("100")});await gasTx.wait();
  const wld=new ethers.Contract(a.wld,["function mint(address,uint256)"],signer);
  const wldTx=await wld.mint(address,ethers.parseUnits("1000",18));await wldTx.wait();
  faucetCooldown.set(key,now);
  log("FAUCET_GRANTED",{address,nativeTx:gasTx.hash,mockWldTx:wldTx.hash,nativeAmount:"100",mockWldAmount:"1000"});
  r.json({ok:true,address,nativeAmount:"100",mockWldAmount:"1000",nativeTx:gasTx.hash,mockWldTx:wldTx.hash});
 }catch(e){log("FAUCET_ERROR",{address,error:e.message});r.status(500).json({error:"faucet_failed",detail:e.shortMessage||e.message});}
});
app.get("/config.js",(_q,r)=>{if(!ready||!fs.existsSync(FILE))return r.status(503).send("window.WORLD_COLONIES_CONFIG = {};");const a=JSON.parse(fs.readFileSync(FILE));const c={chainId:CHAIN_ID,rpcUrl:"https://"+(process.env.RENDER_EXTERNAL_HOSTNAME||"localhost"),seasonId:Number(a.seasonId),deploymentBlock:a.deploymentBlock,combatDeploymentBlock:a.deploymentBlock,contracts:{wld:a.wld,seasonManager:a.seasonManager,landNFT:a.landNFT,landSale:a.landSale,combatAvatarNFT:a.combatAvatarNFT,combatAvatarSale:a.combatAvatarSale,prizeVault:a.prizeVault},seasonContracts:{[a.seasonId]:{productionEngine:a.productionEngine,combatEngine:a.combatEngine,landProgression:a.landProgression,rankingEngine:a.rankingEngine}}};r.type("application/javascript").send("window.WORLD_COLONIES_CONFIG = "+JSON.stringify(c)+";");});
const rpcRate=new Map();
app.post("/",express.raw({type:"*/*",limit:"5mb"}),async(q,r)=>{
 if(!ready)return r.status(503).json({error:"devnet_not_ready"});
 const ip=q.ip||q.socket.remoteAddress,now=Date.now(),entry=rpcRate.get(ip)||{start:now,count:0};
 if(now-entry.start>60000){entry.start=now;entry.count=0;} entry.count++;rpcRate.set(ip,entry);
 if(entry.count>1200)return r.status(429).json({error:"rpc_rate_limited"});
 try{
  const payload=JSON.parse(q.body.toString("utf8"));
  const items=Array.isArray(payload)?payload:[payload];
  const forbidden=items.filter(x=>x&&typeof x.method==="string"&&(x.method==="eth_sendTransaction"||x.method==="eth_sign"||x.method.startsWith("personal_")||x.method.startsWith("hardhat_")||x.method.startsWith("evm_")||x.method.startsWith("miner_")||x.method.startsWith("anvil_")||x.method.startsWith("debug_")));
  if(forbidden.length){const denied=forbidden.map(x=>({jsonrpc:"2.0",id:x.id??null,error:{code:-32601,message:"Method disabled on public devnet RPC; submit signed raw transactions only."}}));return r.type("application/json").send(Array.isArray(payload)?denied:denied[0]);}
  const u=await fetch("http://127.0.0.1:8545",{method:"POST",headers:{"content-type":"application/json"},body:q.body});
  r.status(u.status).type(u.headers.get("content-type")||"application/json").send(Buffer.from(await u.arrayBuffer()));
 }catch(e){log("RPC_PROXY_ERROR",{error:e.message});r.status(400).json({error:"invalid_or_unavailable_rpc"});}
});
app.use(express.static(WEB,{index:"index.html"}));app.listen(PORT,"0.0.0.0",()=>log("HTTP_LISTENING",{port:PORT}));
boot().catch(e=>{log("BOOT_FATAL",{error:e.stack||e.message});process.exit(1);});
