// Isolated WORLD COLONIES Sepolia demo configuration. Never imported by the World App client.
window.WORLD_COLONIES_CONFIG = {
  chainId: 4801,
  rpcUrl: "https://worldchain-sepolia.g.alchemy.com/public",
  worldAppId: "",
  seasonId: 1,
  deploymentBlock: 38892660,
  combatDeploymentBlock: 38892680,
  seasonTokenPoolUrl: "",
  seasonTokenPoolUrls: {},
  contracts: {
    seasonManager: "0x7D0D5bDe2A073b4A77407563c9702092d4E56255",
    landNFT: "0x33F52525C6F42a9de3892289593b3cEf335A3525",
    landSale: "0x25065122724b148DE2D1C5fD9CdE552DF9ea9199",
    prizeVault: "0xF9738De0B1D2DbcEa61Be0d440544F10f28871a9",
    playerRegistry: "0x0cc99d09F5a4a1d44A8B5CAFc776b5273AB90872",
    adminAssetController: "0x17883eDD5eCa01dD25Db3c98995d04c68c7F3eb2",
    combatAvatarNFT: "0x0A6D01d540A51FDc2193487E629902fCee43273C",
    combatAvatarSale: "0x9f0740A6001A1473f9A92a2F9ec14E51aA275852"
  },
  seasonContracts: {
    "1": {
      productionEngine: "0xBb8AD1106C32B3cBb9F29fFF329daea1F5c7CB1E",
      seasonEventEngine: "0x941af339A24C2f02764B38Cd5B13683f6CEDf02f",
      landProgression: "0x81482bF3aD18688Cb6Efb8f693aeA78d5fbDC7C6",
      rankingEngine: "0xdfb2D521d8806D9D04f8f02aE739AEAFf17ca328",
      combatEngine: "0xc7Fa6e1c6dB3c29E5af479Ac87d30Dd0f9fc3a19"
    }
  }
};