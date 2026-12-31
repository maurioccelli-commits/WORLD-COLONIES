const assert=require("node:assert/strict");
const {validateAdminOwner}=require("./admin-owner-validation");
const {ethers}=require("ethers");
const address="0x"+"1".repeat(40),zero=ethers.ZeroAddress,code="0x6001600055";
function provider(bytecode){return {getCode:async()=>bytecode}}
function safeEthers(owners=[address,"0x"+"2".repeat(40),"0x"+"3".repeat(40)],threshold=2n,modules=[]){
 return {...ethers,Contract:class{async getOwners(){return owners}async getThreshold(){return threshold}async getModulesPaginated(){return [modules,ethers.ZeroAddress]}}};
}
async function run(){
 await assert.rejects(validateAdminOwner({address,provider:provider("0x"),ethers,ownerType:"smart-account"}),/no tiene bytecode/);
 const smart=await validateAdminOwner({address,provider:provider(code),ethers,ownerType:"smart-account"});
 assert.equal(smart.type,"smart-account");assert.equal(smart.codeHash,ethers.keccak256(code));
 await assert.rejects(validateAdminOwner({address,provider:provider(code),ethers,ownerType:"eoa"}),/contiene bytecode/);
 await assert.rejects(validateAdminOwner({address,provider:provider("0x"),ethers,ownerType:"safe"}),/no tiene bytecode/);
 const safe=await validateAdminOwner({address,provider:provider(code),ethers:safeEthers(),ownerType:"safe"});
 assert.equal(safe.type,"safe");
 const singleOwnerSafe=await validateAdminOwner({address,provider:provider(code),ethers:safeEthers([address],1n),ownerType:"safe"});
 assert.equal(singleOwnerSafe.type,"safe");
 await assert.rejects(validateAdminOwner({address,provider:provider(code),ethers:safeEthers([address,address],1n),ownerType:"safe"}),/propietarios únicos/);
 await assert.rejects(validateAdminOwner({address,provider:provider(code),ethers:safeEthers([address],2n),ownerType:"safe"}),/umbral válido/);
 await assert.rejects(validateAdminOwner({address,provider:provider(code),ethers:safeEthers([address],1n,["0x"+"4".repeat(40)]),ownerType:"safe"}),/ningún módulo/);
 await assert.rejects(validateAdminOwner({address,provider:provider(code),ethers,ownerType:"auto"}),/no se pudo verificar como Safe/);
 await assert.rejects(validateAdminOwner({address:zero,provider:provider("0x"),ethers,ownerType:"eoa"}),/válida y no nula/);
 console.log("Admin owner validation tests passed.");
}
run().catch(error=>{console.error(error);process.exitCode=1});
