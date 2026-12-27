/* MetaMask connection wrapper: switch/add Sepolia before the shared game client connects. */
const WC_SEPOLIA_CHAIN = {chainId:"0x12c1",chainName:"World Chain Sepolia",nativeCurrency:{name:"ETH",symbol:"ETH",decimals:18},rpcUrls:["https://worldchain-sepolia.g.alchemy.com/public"],blockExplorerUrls:["https://sepolia.worldscan.org"]};
async function ensureMetaMaskSepolia(){
  if(!window.ethereum)throw new Error("Instalá o abrí MetaMask para entrar a la demo.");
  let current=await window.ethereum.request({method:"eth_chainId"});
  if(String(current).toLowerCase()!==WC_SEPOLIA_CHAIN.chainId){
    try{await window.ethereum.request({method:"wallet_switchEthereumChain",params:[{chainId:WC_SEPOLIA_CHAIN.chainId}]});}
    catch(error){
      if(error.code!==4902)throw error;
      await window.ethereum.request({method:"wallet_addEthereumChain",params:[WC_SEPOLIA_CHAIN]});
      await window.ethereum.request({method:"wallet_switchEthereumChain",params:[{chainId:WC_SEPOLIA_CHAIN.chainId}]});
    }
    current=await window.ethereum.request({method:"eth_chainId"});
  }
  if(String(current).toLowerCase()!==WC_SEPOLIA_CHAIN.chainId)throw new Error("MetaMask no quedó conectada a World Chain Sepolia.");
  window.WC_WORLD_PROVIDER=window.ethereum;
}
async function connectWallet(){
  try{await ensureMetaMaskSepolia();await connectWalletCore();}
  catch(error){
    const message=error?.message||"No se pudo conectar MetaMask.";
    if(typeof notice==="function")notice("saleNotice",message);
    if(typeof log==="function")log("Conexión MetaMask: "+message);
  }
}