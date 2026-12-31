const SAFE_ABI=[
 "function getOwners() view returns(address[])",
 "function getThreshold() view returns(uint256)",
 "function getModulesPaginated(address,uint256) view returns(address[],address)"
];
async function validateAdminOwner({address,provider,ethers,ownerType="auto"}){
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
 }catch(error){
  throw new Error("ADMIN_OWNER_ADDRESS contiene bytecode pero no se pudo verificar como Safe. Causa RPC/ABI: " + (error?.shortMessage || error?.message || "unknown").slice(0,240) + ". Si es una World App Smart Account, configura ADMIN_OWNER_TYPE=smart-account solo después de verificar su implementación y sender ERC-4337.");
 }
 if(owners.length<1||new Set(owners.map(owner=>owner.toLowerCase())).size!==owners.length||BigInt(threshold)<1n||BigInt(threshold)>BigInt(owners.length)||modules.length!==0){
  throw new Error("La Safe administradora debe tener propietarios únicos, un umbral válido entre 1 y el total de propietarios, y ningún módulo habilitado.");
 }
 return {type:"safe",codeHash:ethers.keccak256(code)};
}
module.exports={validateAdminOwner};
