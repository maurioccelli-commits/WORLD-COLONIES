const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"world-transactions.js"),"utf8");
const hash="0x"+"a".repeat(64),txHash="0x"+"b".repeat(64),to="0x"+"1".repeat(40),to2="0x"+"2".repeat(40),data="0x095ea7b3",data2="0xabcdef01";
async function run(){
 let payload=null,calls=0,sendCalls=0;const submittedCallbacks=[];
 const window={WC_MINIKIT:{isInWorldApp:()=>true,sendTransaction:async value=>{sendCalls++;payload=value;return {executedWith:"minikit",data:{userOpHash:hash,from:to}}}}};
 const receipt={status:1,logs:[]};
 const provider={waitForTransaction:async(hashArg,confirmations,timeout)=>{assert.equal(hashArg,txHash);assert.equal(confirmations,1);return receipt}};
 const context={window,fetch:async url=>{calls++;if(calls===1){assert.equal(submittedCallbacks.length,1);assert.equal(submittedCallbacks[0].userOpHash,hash)}assert.equal(url,"https://developer.world.org/api/v2/minikit/userop/"+hash);return {ok:true,json:async()=>({status:"success",userOpHash:hash,transaction_hash:txHash,sender:to})}},Date,setTimeout};
 vm.runInNewContext(source,context);
 const result=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([{to,data},{to:to2,data:data2}],{fetchImpl:context.fetch,provider,intervalMs:250,timeoutMs:250,onSubmitted:info=>submittedCallbacks.push(info)});
 assert.deepEqual(JSON.parse(JSON.stringify(payload)),{chainId:480,transactions:[{to,data},{to:to2,data:data2}]});
 assert.equal(sendCalls,1);assert.equal(submittedCallbacks.length,2);assert.equal(submittedCallbacks[1].transactionHash,txHash);assert.equal(result.userOpHash,hash);assert.equal(result.transactionHash,txHash);assert.equal(result.receipt,receipt);assert.equal(calls,1);
 const guarded=await window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([{to,data}],{fetchImpl:context.fetch,provider,expectedSender:to,intervalMs:250,timeoutMs:250});
 assert.equal(guarded.sender,to);
 await assert.rejects(window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([{to,data}],{fetchImpl:context.fetch,provider,expectedSender:to2,intervalMs:250,timeoutMs:250}),e=>e.code==="USER_OP_SENDER_MISMATCH");
 const contract={target:to,interface:{encodeFunctionData:(method,args)=>{assert.equal(method,"register");assert.deepEqual(args,[]);return data2}}};
 const call=await window.WC_WORLD_TRANSACTIONS.submitContractCall(contract,"register",[],provider,{fetchImpl:context.fetch,intervalMs:250,timeoutMs:250});
 assert.equal(call.transactionHash,txHash);assert.equal(payload.transactions[0].data,data2);

 await assert.rejects(window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([{to,data}],{fetchImpl:context.fetch,provider:{waitForTransaction:async()=>({status:0})},intervalMs:250,timeoutMs:250}),e=>e.code==="TRANSACTION_REVERTED");
 await assert.rejects(window.WC_WORLD_TRANSACTIONS.submitAtomicBatch([{to,data}],{fetchImpl:context.fetch,provider:{waitForTransaction:async()=>null},intervalMs:250,timeoutMs:250}),e=>e.code==="TRANSACTION_RECEIPT_PENDING");
 assert.throws(()=>window.WC_WORLD_TRANSACTIONS.validateTransactions([{to:"bad",data}]),/Dirección inválida/);
 const outside={WC_MINIKIT:{isInWorldApp:()=>false,sendTransaction:async()=>{throw Error("must not run")}}};
 vm.runInNewContext(source,{window:outside,fetch:context.fetch,Date,setTimeout});
 await assert.rejects(outside.WC_WORLD_TRANSACTIONS.submitAtomicBatch([{to,data}],{fetchImpl:context.fetch}),e=>e.code==="WORLD_APP_REQUIRED");
 console.log("World App transaction adapter tests passed.");
}
run().catch(error=>{console.error(error);process.exitCode=1});
