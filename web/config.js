// WORLD COLONIES seasonal web client configuration.
// Populate addresses from each season's Sepolia deployment output. Never put private keys here.
window.WORLD_COLONIES_CONFIG = {
  chainId: 4801,
  rpcUrl: "https://worldchain-sepolia.g.alchemy.com/public",
  seasonId: 0, // 0 = automatically select the current or next scheduled season.
  deploymentBlock: 0,
  seasonTokenPoolUrl: "",
  seasonTokenPoolUrls: {},
  contracts: {
    seasonManager: "0x0000000000000000000000000000000000000000",
    landNFT: "0x0000000000000000000000000000000000000000",
    landSale: "0x0000000000000000000000000000000000000000",
    prizeVault: "0x0000000000000000000000000000000000000000"
  },
  seasonContracts: {
    "1": {
      productionEngine: "0x0000000000000000000000000000000000000000",
      forceAllocationEngine: "0x0000000000000000000000000000000000000000",
      combatEngine: "0x0000000000000000000000000000000000000000",
      rankingEngine: "0x0000000000000000000000000000000000000000",
      avatarShop: "0x0000000000000000000000000000000000000000",
      shieldEngine: "0x0000000000000000000000000000000000000000",
      objectiveEngine: "0x0000000000000000000000000000000000000000"
    }
  }
};
