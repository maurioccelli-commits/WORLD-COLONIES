const express = require("express");
const { createHealthRouter } = require("./routes/health");
const { createStatusRouter } = require("./routes/status");
const { createConfigRouter } = require("./routes/config");
const { createFaucetRouter } = require("./routes/faucet");
const { createRpcProxyRouter } = require("./routes/rpc-proxy");

function createApp({ runtime, logger, config, ethers, fetchImpl }) {
  const app = express();
  // Render terminates TLS and forwards the original client IP through one trusted proxy hop.
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  app.use(createHealthRouter(runtime, config));
  app.use(createStatusRouter(logger, runtime, config));
  app.use(createConfigRouter(runtime, config));
  app.use(createFaucetRouter({ runtime, logger, config, ethers }));
  app.use(createRpcProxyRouter({ runtime, logger, config, fetchImpl }));
  app.use(express.static(config.WEB, { index: "index.html" }));
  return app;
}
module.exports = { createApp };
