const express = require("express");
function createStatusRouter(logger, runtime, config) {
  const router = express.Router();
  router.get("/api/status", (_req, res) => res.json({ ready: runtime.isReady(), chainId: config.CHAIN_ID, logs: logger.getRecent(100) }));
  return router;
}
module.exports = { createStatusRouter };
