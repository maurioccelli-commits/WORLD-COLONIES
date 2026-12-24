const express = require("express");
function createFaucetRouter({ runtime, logger, config, ethers }) {
  const router = express.Router();
  const cooldowns = new Map();
  router.post("/api/faucet", express.json({ limit: "10kb" }), async (req, res) => {
    if (!runtime.isReady()) return res.status(503).json({ error: "devnet_not_ready" });
    const address = req.body && req.body.address;
    if (!ethers.isAddress(address || "")) return res.status(400).json({ error: "invalid_wallet_address" });
    const key = address.toLowerCase(), now = Date.now(), last = cooldowns.get(key) || 0;
    if (now - last < 30 * 60 * 1000) return res.status(429).json({ error: "faucet_cooldown_30m" });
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
