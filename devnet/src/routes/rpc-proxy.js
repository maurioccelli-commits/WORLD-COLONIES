const express = require("express");
function createRpcProxyRouter({ runtime, logger, config, fetchImpl = fetch }) {
  const router = express.Router();
  const rate = new Map();
  router.post("/", express.raw({ type: "*/*", limit: "5mb" }), async (req, res) => {
    if (!runtime.isReady()) return res.status(503).json({ error: "devnet_not_ready" });
    const ip = req.ip || req.socket.remoteAddress, now = Date.now();
    const entry = rate.get(ip) || { start: now, count: 0 };
    if (now - entry.start > 60000) { entry.start = now; entry.count = 0; }
    entry.count += 1; rate.set(ip, entry);
    if (rate.size > 10000) {
      for (const [entryIp, window] of rate) if (now - window.start > 60 * 60 * 1000) rate.delete(entryIp);
      while (rate.size > 10000) rate.delete(rate.keys().next().value);
    }
    if (entry.count > 1200) return res.status(429).json({ error: "rpc_rate_limited" });
    try {
      const payload = JSON.parse(req.body.toString("utf8"));
      const items = Array.isArray(payload) ? payload : [payload];
      const forbidden = items.filter(item => item && typeof item.method === "string" &&
        (/^(eth_sendTransaction|eth_sign|eth_signTransaction|eth_signTypedData(?:_v[0-9]+)?)$/i.test(item.method) ||
         /^(personal_|hardhat_|evm_|miner_|anvil_|debug_|admin_)/i.test(item.method)));
      if (forbidden.length) {
        const message = "Batch rejected because it contains a disabled method.";
        if (Array.isArray(payload)) {
          const denied = items
            .filter(item => item && item.id !== undefined && item.id !== null)
            .map(item => ({
              jsonrpc: "2.0",
              id: item.id,
              error: forbidden.includes(item)
                ? { code: -32601, message: "Method disabled on public devnet RPC; submit signed raw transactions only." }
                : { code: -32600, message }
            }));
          return res.type("application/json").send(denied);
        }
        return res.type("application/json").send({
          jsonrpc: "2.0",
          id: payload.id ?? null,
          error: { code: -32601, message: "Method disabled on public devnet RPC; submit signed raw transactions only." }
        });
      }
      const upstream = await fetchImpl(config.RPC_URL, {
        method: "POST", headers: { "content-type": "application/json" }, body: req.body
      });
      res.status(upstream.status).type(upstream.headers.get("content-type") || "application/json").send(Buffer.from(await upstream.arrayBuffer()));
    } catch (error) {
      logger.log("RPC_PROXY_ERROR", { error: error.message });
      res.status(400).json({ error: "invalid_or_unavailable_rpc" });
    }
  });
  return router;
}
module.exports = { createRpcProxyRouter };
