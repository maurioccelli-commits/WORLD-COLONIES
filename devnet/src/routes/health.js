const express = require("express");
function createHealthRouter(runtime, config) {
  const router = express.Router();
  router.get("/healthz", (_req, res) => res.status(runtime.isReady() ? 200 : 503).json({ ok: runtime.isReady(), chainId: config.CHAIN_ID }));
  return router;
}
module.exports = { createHealthRouter };
