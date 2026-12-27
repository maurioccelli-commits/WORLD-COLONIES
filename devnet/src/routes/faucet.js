const express = require("express");
function createFaucetRouter({ runtime, logger, config, ethers }) {
  const router = express.Router();
  const cooldowns = new Map();
  const ipCooldowns = new Map();
  router.post("/api/faucet", express.json({ limit: "10kb" }), async (req, res) => {
    if (!runtime.isReady()) return res.status(503).json({ error: "devnet_not_ready" });
    const address = req.body && req.body.address;
    if (!ethers.isAddress(address || "")) return res.status(400).json({ error: "invalid_wallet_address" });
    const key = address.toLowerCase(), now = Date.now(), ip = req.ip || req.socket.remoteAddress;
    const last = cooldowns.get(key) || 0, lastIp = ipCooldowns.get(ip) || 0;
    if (now - lastIp < 60 * 1000) return res.status(429).json({ error: "faucet_ip_cooldown_60s" });
    if (now - last < 30 * 60 * 1000) return res.status(429).json({ error: "faucet_cooldown_30m" });
    ipCooldowns.set(ip, now);
    if (ipCooldowns.size > 5000) {
      for (const [entryIp, timestamp] of ipCooldowns) if (now - timestamp > 60 * 60 * 1000) ipCooldowns.delete(entryIp);
      while (ipCooldowns.size > 5000) ipCooldowns.delete(ipCooldowns.keys().next().value);
    }
    if (cooldowns.size > 10000) {
      for (const [wallet, timestamp] of cooldowns) if (now - timestamp > 24 * 60 * 60 * 1000) cooldowns.delete(wallet);
      while (cooldowns.size > 10000) cooldowns.delete(cooldowns.keys().next().value);
    }
    try {
      const deployment = runtime.getDeployment();
      if (!deployment) return res.status(503).json({ error: "devnet_not_ready" });
      const provider = new ethers.JsonRpcProvider(config.RPC_URL);
      const signer = ethers.HDNodeWallet.fromPhrase("test test test test test test test test test test test junk").connect(provider);
      const gasTx = await signer.sendTransaction({ to: address, value: ethers.parseEther("100") });
      await gasTx.wait();
      const wld = new ethers.Contract(deployment.wld, ["function mint(address,uint256)"], signer);
      const wldTx = await wld.mint(address, ethers.parseUnits("1000", 18));
      await wldTx.wait();
      cooldowns.set(key, now);
      logger.log("FAUCET_GRANTED", { address, nativeTx: gasTx.hash, mockWldTx: wldTx.hash, nativeAmount: "100", mockWldAmount: "1000" });
      res.json({ ok: true, address, nativeAmount: "100", mockWldAmount: "1000", nativeTx: gasTx.hash, mockWldTx: wldTx.hash });
    } catch (error) {
      logger.log("FAUCET_ERROR", { address, error: error.message });
      res.status(500).json({ error: "faucet_failed", detail: error.shortMessage || error.message });
    }
  });
  return router;
}
module.exports = { createFaucetRouter };
