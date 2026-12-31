/* Atomic World App transaction submission and UserOperation receipt reconciliation. */
(function(){
 const API_BASE="https://developer.world.org/api/v2/minikit/userop/";
 const HASH=/^0x[0-9a-fA-F]{64}$/;
 const ADDRESS=/^0x[0-9a-fA-F]{40}$/;
 const DATA=/^0x(?:[0-9a-fA-F]{2})*$/;
 function fail(message,code,extra){
  const error=new Error(message);error.code=code;
  if(extra)Object.assign(error,extra);
  return error;
 }
 function validateTransactions(transactions){
  if(!Array.isArray(transactions)||transactions.length<1)throw fail("El lote está vacío.","INVALID_BATCH");
  return transactions.map((tx,index)=>{
   if(!tx||!ADDRESS.test(tx.to||""))throw fail("Dirección inválida en la operación "+index+".","INVALID_BATCH");
   if(typeof tx.data!=="string"||!DATA.test(tx.data)||tx.data==="0x")throw fail("Calldata inválida en la operación "+index+".","INVALID_BATCH");
   if(tx.value!==undefined&&(typeof tx.value!=="string"||!/^0x[0-9a-fA-F]+$/.test(tx.value)))throw fail("Valor inválido en la operación "+index+".","INVALID_BATCH");
   return {to:tx.to,data:tx.data,...(tx.value===undefined?{}:{value:tx.value})};
  });
 }
 async function waitForUserOperation(userOpHash,options={}){
  if(!HASH.test(userOpHash||""))throw fail("userOpHash inválido.","INVALID_USER_OP_HASH");
  const intervalMs=Number.isFinite(options.intervalMs)?Math.max(250,options.intervalMs):1500;
  const timeoutMs=Number.isFinite(options.timeoutMs)?Math.max(intervalMs,options.timeoutMs):120000;
  const fetchImpl=options.fetchImpl||fetch;
  const started=Date.now();
  while(Date.now()-started<timeoutMs){
   const response=await fetchImpl(API_BASE+userOpHash,{method:"GET",headers:{accept:"application/json"}});
   if(!response||!response.ok)throw fail("No se pudo consultar el estado de la UserOperation.","USER_OP_LOOKUP_FAILED",{userOpHash,httpStatus:response?.status});
   const result=await response.json();
   if(result.userOpHash&&String(result.userOpHash).toLowerCase()!==userOpHash.toLowerCase())throw fail("La API devolvió otra UserOperation.","USER_OP_HASH_MISMATCH",{userOpHash});
   if(result.status==="failed")throw fail("La UserOperation falló en World App.","USER_OP_FAILED",{userOpHash,details:result});
   if(result.status==="success"){
    if(!HASH.test(result.transaction_hash||""))throw fail("La operación figura exitosa pero no incluye transaction_hash.","USER_OP_RECEIPT_INCOMPLETE",{userOpHash,details:result});
    return {userOpHash,transactionHash:result.transaction_hash,sender:result.sender||null,nonce:result.nonce??null};
   }
   if(result.status!=="pending")throw fail("Estado de UserOperation desconocido.","USER_OP_UNKNOWN_STATUS",{userOpHash,status:result.status});
   await new Promise(resolve=>setTimeout(resolve,intervalMs));
  }
  throw fail("La UserOperation sigue pendiente o no pudo confirmarse. Reconciliá el estado on-chain antes de permitir otro intento.","USER_OP_PENDING",{userOpHash});
 }
 async function waitForTransactionReceipt(transactionHash,provider,options={}){
  if(!HASH.test(transactionHash||""))throw fail("transaction_hash inválido.","INVALID_TRANSACTION_HASH");
  if(!provider||typeof provider.waitForTransaction!=="function")throw fail("No hay proveedor RPC para confirmar la transacción on-chain.","RECEIPT_PROVIDER_REQUIRED");
  const timeoutMs=Number.isFinite(options.receiptTimeoutMs)?Math.max(1000,options.receiptTimeoutMs):120000;
  const receipt=await provider.waitForTransaction(transactionHash,1,timeoutMs);
  if(!receipt)throw fail("La transacción todavía no tiene receipt confirmado. Reconciliá el estado on-chain antes de reintentar.","TRANSACTION_RECEIPT_PENDING",{transactionHash});
  if(Number(receipt.status)!==1)throw fail("La transacción de la UserOperation fue revertida on-chain.","TRANSACTION_REVERTED",{transactionHash,receipt});
  return receipt;
 }
 async function submitAtomicBatch(transactions,options={}){
  if(!window.WC_MINIKIT||typeof window.WC_MINIKIT.sendTransaction!=="function"||!window.WC_MINIKIT.isInWorldApp())throw fail("La operación requiere MiniKit dentro de World App.","WORLD_APP_REQUIRED");
  const normalized=validateTransactions(transactions);
  const submitted=await window.WC_MINIKIT.sendTransaction({chainId:480,transactions:normalized});
  if(!submitted||submitted.executedWith!=="minikit")throw fail("La solicitud no fue ejecutada por el puente nativo de World App.","NON_NATIVE_EXECUTION",{result:submitted});
  const userOpHash=submitted.data?.userOpHash;
  if(!HASH.test(userOpHash||""))throw fail("World App no devolvió un userOpHash válido.","INVALID_USER_OP_HASH",{result:submitted});
  if(typeof options.onSubmitted==="function"){try{await options.onSubmitted({userOpHash,sender:submitted.data?.from||null})}catch(error){error.userOpHash=userOpHash;throw error}}
  let userOperation;try{userOperation=await waitForUserOperation(userOpHash,options)}catch(error){error.userOpHash=userOpHash;throw error}
  if(options.expectedSender){
   if(!ADDRESS.test(options.expectedSender))throw fail("La dirección esperada de la Smart Account no es válida.","INVALID_EXPECTED_SENDER",{userOpHash});
   const expected=options.expectedSender.toLowerCase();
   if(submitted.data?.from&&String(submitted.data.from).toLowerCase()!==expected)throw fail("World App devolvió una cuenta remitente distinta de la billetera autorizada.","USER_OP_SENDER_MISMATCH",{userOpHash,expectedSender:options.expectedSender,submittedSender:submitted.data.from});
   if(!userOperation.sender||!ADDRESS.test(userOperation.sender)||userOperation.sender.toLowerCase()!==expected)throw fail("La UserOperation confirmada no corresponde a la Smart Account administrativa conectada.","USER_OP_SENDER_MISMATCH",{userOpHash,expectedSender:options.expectedSender,confirmedSender:userOperation.sender||null});
  }
  if(typeof options.onSubmitted==="function")await options.onSubmitted({userOpHash,transactionHash:userOperation.transactionHash,sender:userOperation.sender||null});
  let receipt;try{receipt=await waitForTransactionReceipt(userOperation.transactionHash,options.provider,options)}catch(error){error.userOpHash=userOpHash;error.transactionHash=userOperation.transactionHash;throw error}
  return {...userOperation,receipt,from:submitted.data?.from||null};
 }
 async function submitContractCall(contract,method,args,provider,options={}){
  if(!contract||!contract.target||!contract.interface||typeof contract.interface.encodeFunctionData!=="function")throw fail("Contrato inválido para enviar la operación.","INVALID_CONTRACT");
  const data=contract.interface.encodeFunctionData(method,args||[]);
  return submitAtomicBatch([{to:contract.target,data,value:"0x0"}],{...options,provider});
 }
 window.WC_WORLD_TRANSACTIONS=Object.freeze({submitAtomicBatch,submitContractCall,waitForUserOperation,waitForTransactionReceipt,validateTransactions});
})();
