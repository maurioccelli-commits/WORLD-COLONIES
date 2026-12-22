// WORLD COLONIES seasonal web client configuration.
// Populate these addresses from the Sepolia deployment output. Never put private keys here.
window.WORLD_COLONIES_CONFIG = {
  chainId: 4801,
  rpcUrl: "https://worldchain-sepolia.g.alchemy.com/public",
  seasonId: 1,
  deploymentBlock: 0,
  seasonTokenPoolUrl: "",
  contracts: {
    seasonManager: "0x0000000000000000000000000000000000000000",
    landNFT: "0x0000000000000000000000000000000000000000",
    landSale: "0x0000000000000000000000000000000000000000",
    productionEngine: "0x0000000000000000000000000000000000000000",
    combatEngine: "0x0000000000000000000000000000000000000000",
    rankingEngine: "0x0000000000000000000000000000000000000000",
    prizeVault: "0x0000000000000000000000000000000000000000"
  }
};
