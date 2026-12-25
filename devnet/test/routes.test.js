const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const configDefaults = require("../src/config");
const { createApp } = require("../src/app");

const deployment = {
  seasonId: 1, deploymentBlock: 100,
  wld: "0x0000000000000000000000000000000000000001",
  seasonManager: "0x0000000000000000000000000000000000000002",
  landNFT: "0x0000000000000000000000000000000000000003",
  landSale: "0x0000000000000000000000000000000000000004",
  combatAvatarNFT: "0x0000000000000000000000000000000000000005",
  combatAvatarSale: "0x0000000000000000000000000000000000000006",
  prizeVault: "0x0000000000000000000000000000000000000007",
  productionEngine: "0x0000000000000000000000000000000000000008",
  seasonEventEngine: "0x0000000000000000000000000000000000000012",
  combatEngine: "0x0000000000000000000000000000000000000009",
  landProgression: "0x0000000000000000000000000000000000000010",
  rankingEngine: "0x0000000000000000000000000000000000000011"
};

async function withServer(app, callback) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  try {
    await callback("http://127.0.0.1:" + address.port);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

function makeApp(overrides = {}) {
  const runtime = {
    ready: false,
    isReady() { return this.ready; },
    getDeployment() { return deployment; }
  };
  const logger = { log() {}, getRecent() { return []; } };
  const ethers = { isAddress(value) { return /^0x[0-9a-fA-F]{40}$/.test(value); } };
  const config = { ...configDefaults };
  return { app: createApp({ runtime, logger, config, ethers, ...overrides }), runtime };
}

test("health and config endpoints reflect readiness and the fixed fake chain", async () => {
  const { app, runtime } = makeApp();
  await withServer(app, async base => {
    let response = await fetch(base + "/healthz");
    assert.equal(response.status, 503);
    runtime.ready = true;
    response = await fetch(base + "/healthz");
    assert.equal(response.status, 200);
    assert.equal((await response.json()).chainId, 31338);
    response = await fetch(base + "/config.js");
    assert.equal(response.status, 200);
    const script = await response.text();
    assert.match(script, /"chainId":31338/);
    assert.match(script, /"seasonId":1/);
    assert.match(script, /"seasonEventEngine":"0x0000000000000000000000000000000000000012"/);
  });
});

test("faucet rejects invalid wallet addresses before attempting transfers", async () => {
  const { app, runtime } = makeApp();
  runtime.ready = true;
  await withServer(app, async base => {
    const response = await fetch(base + "/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: "not-a-wallet" })
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid_wallet_address");
  });
});

test("faucet applies an IP cooldown before attempting test-token transfers", async () => {
  const { app, runtime } = makeApp();
  runtime.ready = true;
  await withServer(app, async base => {
    const request = () => fetch(base + "/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: "0x000000000000000000000000000000000000dEaD" })
    });
    await request();
    const response = await request();
    assert.equal(response.status, 429);
    assert.equal((await response.json()).error, "faucet_ip_cooldown_60s");
  });
});

test("public RPC proxy blocks unlocked signing and debug methods", async () => {
  let forwarded = 0;
  const { app, runtime } = makeApp({
    fetchImpl: async () => { forwarded += 1; throw new Error("must not forward"); }
  });
  runtime.ready = true;
  await withServer(app, async base => {
    for (const method of [
      "eth_sendTransaction", "eth_sign", "eth_signTransaction",
      "eth_signTypedData_v4", "personal_sign", "hardhat_setBalance",
      "evm_setNextBlockTimestamp", "debug_traceTransaction", "admin_nodeInfo"
    ]) {
      const response = await fetch(base + "/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: method, method, params: [] })
      });
      const result = await response.json();
      assert.equal(response.status, 200, method);
      assert.equal(result.error.code, -32601, method);
    }
    assert.equal(forwarded, 0);
  });
});

test("RPC proxy returns a response for every item in a rejected mixed batch", async () => {
  let forwarded = 0;
  const { app, runtime } = makeApp({
    fetchImpl: async () => { forwarded += 1; throw new Error("must not forward"); }
  });
  runtime.ready = true;
  await withServer(app, async base => {
    const response = await fetch(base + "/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
        { jsonrpc: "2.0", id: 2, method: "eth_signTypedData_v4", params: [] }
      ])
    });
    const result = await response.json();
    assert.equal(result.length, 2);
    assert.equal(result[0].id, 1);
    assert.equal(result[0].error.code, -32600);
    assert.equal(result[1].id, 2);
    assert.equal(result[1].error.code, -32601);
    assert.equal(forwarded, 0);
  });
});

test("public RPC proxy forwards allowed read methods to the isolated local chain", async () => {
  let target = "";
  const { app, runtime } = makeApp({
    fetchImpl: async (url) => {
      target = url;
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x7a6a" }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
  });
  runtime.ready = true;
  await withServer(app, async base => {
    const response = await fetch(base + "/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).result, "0x7a6a");
    assert.equal(target, configDefaults.RPC_URL);
  });
});
