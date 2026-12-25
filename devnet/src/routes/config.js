const express = require("express");
function createConfigRouter(runtime, config) {
  const router = express.Router();
  router.get("/config.js", (_req, res) => {
    const addresses = runtime.getDeployment();
    if (!runtime.isReady() || !addresses) return res.status(503).type("application/javascript").send("window.WORLD_COLONIES_CONFIG = {};");
    const settings = {
      chainId: config.CHAIN_ID,
      rpcUrl: "https://" + (process.env.RENDER_EXTERNAL_HOSTNAME || "localhost"),
      seasonId: Number(addresses.seasonId),
      deploymentBlock: addresses.deploymentBlock,
      combatDeploymentBlock: addresses.deploymentBlock,
      contracts: {
        wld: addresses.wld, seasonManager: addresses.seasonManager, landNFT: addresses.landNFT,
        landSale: addresses.landSale, combatAvatarNFT: addresses.combatAvatarNFT,
        combatAvatarSale: addresses.combatAvatarSale, prizeVault: addresses.prizeVault
      },
      seasonContracts: {
        [addresses.seasonId]: {
          productionEngine: addresses.productionEngine, combatEngine: addresses.combatEngine,
          landProgression: addresses.landProgression, rankingEngine: addresses.rankingEngine,
          seasonEventEngine: addresses.seasonEventEngine
        }
      }
    };
    res.type("application/javascript").send("window.WORLD_COLONIES_CONFIG = " + JSON.stringify(settings) + ";");
  });
  return router;
}
module.exports = { createConfigRouter };
