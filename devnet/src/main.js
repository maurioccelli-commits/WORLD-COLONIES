const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const config = require("./config");
const { createLogger } = require("./logger");
const { createChainRuntime } = require("./chain/runtime");
const { createApp } = require("./app");

function start() {
  process.env.WORLD_COLONIES_DEVNET_CHAIN_ID = String(config.CHAIN_ID);
  const logger = createLogger();
  const ethers = require(path.join(config.CONTRACTS, "node_modules/ethers"));
  const runtime = createChainRuntime({
    spawn, spawnSync, logger, config,
    onFatal: error => { logger.log("CHAIN_FATAL", { error: error.message }); process.exit(1); }
  });
  const app = createApp({ runtime, logger, config, ethers });
  const server = app.listen(config.PORT, "0.0.0.0", () => logger.log("HTTP_LISTENING", { port: config.PORT }));
  let stopping = false;
  function shutdown(signal) {
    if (stopping) return;
    stopping = true;
    logger.log("SHUTDOWN", { signal });
    runtime.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
  runtime.start().catch(error => {
    logger.log("BOOT_FATAL", { error: error.stack || error.message });
    runtime.stop();
    process.exit(1);
  });
  return { app, server, runtime };
}
module.exports = { start };
