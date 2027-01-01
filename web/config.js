// WORLD COLONIES World App Mini App configuration.
// Production target: World Chain Mainnet. Never put private keys or World ID signing keys here.
window.WORLD_COLONIES_CONFIG = {
  chainId: 480,
  rpcUrl: "https://worldchain-mainnet.g.alchemy.com/public",
  worldAppId: "app_23d95e18d27fad349fc7161bd7688719", // Public Mini App ID from World Developer Portal.
  seasonId: 0, // 0 = automatically select the current or next scheduled season.
  deploymentBlock: 0,
  combatDeploymentBlock: 0, // Optional: first block of the season CombatEngine deployment for attack feed indexing.
  seasonTokenPoolUrl: "",
  rankingApiUrl: "", // Public read-only ranking indexer base URL; set when the indexer service is deployed.
  seasonTokenPoolUrls: {},
  admin: {
    ownerAddress: "0xB893c1812872C9fAae545c58212b26b5929B96f8",
    safeAddress: "0x9980305c44450fC469b307640F6861eCE6Ec2cA2",
    safeSignerAddress: "0xB893c1812872C9fAae545c58212b26b5929B96f8"
  },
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
      landProgression: "0x0000000000000000000000000000000000000000",
      combatConsumables: "0x0000000000000000000000000000000000000000"
    }
  }
};
