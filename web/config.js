// WORLD COLONIES seasonal web client configuration.
// Populate addresses from each season's Sepolia deployment output. Never put private keys here.
window.WORLD_COLONIES_CONFIG = {
  chainId: 4801,
  rpcUrl: "https://worldchain-sepolia.g.alchemy.com/public",
  seasonId: 0, // 0 = automatically select the current or next scheduled season.
  deploymentBlock: 0,
  combatDeploymentBlock: 0, // Optional: first block of the season CombatEngine deployment for attack feed indexing.
  seasonTokenPoolUrl: "",
  seasonTokenPoolUrls: {},
  contracts: {
    seasonManager: "0x0000000000000000000000000000000000000000",
    landNFT: "0x0000000000000000000000000000000000000000",
    landSale: "0x0000000000000000000000000000000000000000",
    prizeVault: "0x0000000000000000000000000000000000000000",
    playerRegistry: "0x0000000000000000000000000000000000000000",
    adminAssetController: "0x0000000000000000000000000000000000000000",
    combatAvatarNFT: "0x0000000000000000000000000000000000000000",
    combatAvatarSale: "0x0000000000000000000000000000000000000000"
  },
  seasonContracts: {
    "1": {
      productionEngine: "0x0000000000000000000000000000000000000000",
      combatEngine: "0x0000000000000000000000000000000000000000",
      rankingEngine: "0x0000000000000000000000000000000000000000",
      landProgression: "0x0000000000000000000000000000000000000000"
    }
  }
};
