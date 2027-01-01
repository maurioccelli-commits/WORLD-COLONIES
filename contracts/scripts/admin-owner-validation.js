const SAFE_ABI=[
 "function getOwners() view returns(address[])",
 "function getThreshold() view returns(uint256)",
 "function getModulesPaginated(address,uint256) view returns(address[],address)"
];
async function validateAdminOwner({address,provider,ethers,ownerType="auto",expectedSafeOwner}){
 if(!ethers.isAddress(address)||address===ethers.ZeroAddress)throw new Error("ADMIN_OWNER_ADDRESS debe ser una dirección EVM válida y no nula.");
 if(!["auto","eoa","safe","smart-account"].includes(ownerType))throw new Error("ADMIN_OWNER_TYPE debe ser auto, eoa, safe o smart-account.");
 const code=await provider.getCode(address),hasCode=code!=="0x";
 if(ownerType==="eoa"){
  if(hasCode)throw new Error("ADMIN_OWNER_TYPE=eoa pero ADMIN_OWNER_ADDRESS contiene bytecode.");
  return {type:"eoa",codeHash:null};
 }
 if(ownerType==="smart-account"){
  if(!hasCode)throw new Error("ADMIN_OWNER_TYPE=smart-account pero ADMIN_OWNER_ADDRESS no tiene bytecode en esta red.");
  return {type:"smart-account",codeHash:ethers.keccak256(code)};
 }
 if(!hasCode){
  if(ownerType==="safe")throw new Error("ADMIN_OWNER_TYPE=safe pero ADMIN_OWNER_ADDRESS no tiene bytecode.");
  return {type:"eoa",codeHash:null};
 }
 const safe=new ethers.Contract(address,SAFE_ABI,provider);
 let owners,threshold,modules;
 try{
  [owners,threshold]=await Promise.all([safe.getOwners(),safe.getThreshold()]);
  [modules]=await safe.getModulesPaginated("0x0000000000000000000000000000000000000001",10);
 }catch{
  throw new Error("ADMIN_OWNER_ADDRESS contiene bytecode pero no se pudo verificar como Safe. Si es una World App Smart Account, configura ADMIN_OWNER_TYPE=smart-account y valida su sender ERC-4337.");
 }
 if(owners.length!==1||new Set(owners.map(owner=>owner.toLowerCase())).size!==1||BigInt(threshold)!==1n||modules.length!==0){
  throw new Error("La Safe administradora debe tener exactamente un propietario, umbral 1 y ningún módulo habilitado.");
 }
 if(expectedSafeOwner){
  if(!ethers.isAddress(expectedSafeOwner)||owners[0].toLowerCase()!==expectedSafeOwner.toLowerCase()){
   throw new Error("El único propietario de la Safe no coincide con ADMIN_SAFE_SIGNER_ADDRESS.");
  }
 }
 return {type:"safe",codeHash:ethers.keccak256(code)};
}
module.exports={validateAdminOwner};
