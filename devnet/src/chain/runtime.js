const fs = require("node:fs");
const { sleep } = require("../shared/time");

function createChainRuntime({ spawn, spawnSync, logger, config, onFatal = () => {} }) {
  let ready = false;
  let chainProcess = null;
  let botProcess = null;
  let stopping = false;

  async function waitForRpc() {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try {
        const response = await fetch(config.RPC_URL, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
        });
        const result = await response.json();
        if (result.result === "0x" + config.CHAIN_ID.toString(16)) return;
      } catch (_) {}
      await sleep(1000);
    }
    throw new Error("Hardhat RPC timeout");
  }

  async function start() {
    process.env.WORLD_COLONIES_DEVNET_CHAIN_ID = String(config.CHAIN_ID);
    chainProcess = spawn("npx", ["hardhat", "node", "--hostname", "127.0.0.1", "--port", "8545"], {
      cwd: config.CONTRACTS,
      env: { ...process.env, WORLD_COLONIES_DEVNET_CHAIN_ID: String(config.CHAIN_ID) }
    });
    chainProcess.stdout.on("data", buffer => logger.log("CHAIN", { message: buffer.toString().trim().slice(0, 900) }));
    chainProcess.stderr.on("data", buffer => logger.log("CHAIN_WARN", { message: buffer.toString().trim().slice(0, 900) }));
    chainProcess.on("exit", code => {
      ready = false;
      logger.log("CHAIN_EXIT", { code });
      if (!stopping) onFatal(new Error("Devnet blockchain process exited."));
    });

    await waitForRpc();
    logger.log("CHAIN_READY", { chainId: config.CHAIN_ID });

    const deployment = spawnSync("npx", ["hardhat", "run", "scripts/deploy-devnet.js", "--network", "localhost"], {
      cwd: config.CONTRACTS,
      encoding: "utf8",
      env: {
        ...process.env,
        WLD_TOKEN_ADDRESS: "",
        SEASON_DURATION_DAYS: "15",
        SEASON_TOKEN_NAME: "WORLD COLONIES Devnet Season",
        SEASON_TOKEN_SYMBOL: "WCDN",
        SEASON_START_DELAY_SECONDS: "3600",
        LAND_PRESALE_DURATION_SECONDS: "0",
        LAND_PRICE_WLD: "1",
        COMBAT_AVATAR_PRICE_WLD: "2.5",
        SHIELD_PRICE_WLD: "0.05",
        ATTACK_BOOST_PRICE_WLD: "0.05",
        TOKENS_PER_LAND_PER_HOUR: "10"
      }
    });
    if (deployment.stdout) logger.log("DEPLOY_OUTPUT", { message: deployment.stdout.slice(-5000) });
    if (deployment.stderr) logger.log("DEPLOY_STDERR", { message: deployment.stderr.slice(-2500) });
    if (deployment.status !== 0 || !fs.existsSync(config.DEPLOYMENT_FILE)) {
      throw new Error("Devnet deployment failed");
    }

    const addresses = JSON.parse(fs.readFileSync(config.DEPLOYMENT_FILE, "utf8"));
    logger.log("CONTRACTS_DEPLOYED", {
      seasonId: addresses.seasonId,
      contracts: {
        wld: addresses.wld, seasonToken: addresses.seasonToken, seasonManager: addresses.seasonManager,
        landNFT: addresses.landNFT, landSale: addresses.landSale, avatarNFT: addresses.combatAvatarNFT,
        avatarSale: addresses.combatAvatarSale, production: addresses.productionEngine,
        eventEngine: addresses.seasonEventEngine, combat: addresses.combatEngine,
        progression: addresses.landProgression, ranking: addresses.rankingEngine,
        prizeVault: addresses.prizeVault
      },
      bots: addresses.botAccounts.length
    });

    botProcess = spawn("npx", ["hardhat", "run", "scripts/devnet-bots.js", "--network", "localhost"], { cwd: config.CONTRACTS });
    botProcess.stdout.on("data", buffer => {
      for (const line of buffer.toString().trim().split("\n")) if (line) logger.log("BOT", { message: line.slice(0, 1400) });
    });
    botProcess.stderr.on("data", buffer => logger.log("BOT_ERROR", { message: buffer.toString().trim().slice(0, 1400) }));
    botProcess.on("exit", code => logger.log("BOT_EXIT", { code }));

    ready = true;
    logger.log("DEVNET_READY", { chainId: config.CHAIN_ID, botCount: addresses.botAccounts.length, statePersistence: "ephemeral", chainIdRotatesOnRestart: false });
  }

  function getDeployment() {
    if (!fs.existsSync(config.DEPLOYMENT_FILE)) return null;
    return JSON.parse(fs.readFileSync(config.DEPLOYMENT_FILE, "utf8"));
  }
  function isReady() { return ready; }
  function stop() {
    stopping = true;
    ready = false;
    if (botProcess && !botProcess.killed) botProcess.kill("SIGTERM");
    if (chainProcess && !chainProcess.killed) chainProcess.kill("SIGTERM");
  }
  return { start, stop, isReady, getDeployment };
}
module.exports = { createChainRuntime };
