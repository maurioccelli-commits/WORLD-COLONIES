// WORLD COLONIES World App Mini App configuration.
// Production target: World Chain Mainnet. Never put private keys or World ID signing keys here.
window.WORLD_COLONIES_CONFIG = {
  chainId: 480,
  rpcUrl: "https://worldchain-mainnet.g.alchemy.com/public",
  worldAppId: "", // Public Mini App ID from World Developer Portal; set before registration/release.
  seasonId: 0, // 0 = automatically select the current or next scheduled season.
  deploymentBlock: 0,
  combatDeploymentBlock: 0, // Optional: first block of the season CombatEngine deployment for attack feed indexing.
  seasonTokenPoolUrl: "",
  rankingApiUrl: "", // Public read-only ranking indexer base URL; set when the indexer service is deployed.
  seasonTokenPoolUrls: {},
  contracts: {
    seasonManager: "0x0000000000000000000000000000000000000000",
    landNFT: "0x0000000000000000000000000000000000000000",
    landSale: "0x0000000000000000000000000000000000000000",
    merklePrizeVault: "0x0000000000000000000000000000000000000000",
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
      landProgression: "0x0000000000000000000000000000000000000000",
      combatConsumables: "0x0000000000000000000000000000000000000000"
    }
  }
};
