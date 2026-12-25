const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test("modular Devnet server boots, serves RPC and shuts down cleanly", { timeout: 120000 }, async () => {
  const port = await freePort();
  const entry = path.resolve(__dirname, "../server.js");
  const child = spawn(process.execPath, [entry], {
    cwd: path.resolve(__dirname, "../../contracts"),
    env: {
      ...process.env,
      PORT: String(port),
      WORLD_COLONIES_DEVNET_CHAIN_ID: "31338",
      WLD_TOKEN_ADDRESS: "0x000000000000000000000000000000000000dEaD"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", chunk => { output = (output + chunk.toString()).slice(-12000); });
  child.stderr.on("data", chunk => { output = (output + chunk.toString()).slice(-12000); });
  const base = "http://127.0.0.1:" + port;
  let ready = false;
  try {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null) throw new Error("Devnet process exited early. " + output);
      try {
        const response = await fetch(base + "/healthz", { signal: AbortSignal.timeout(1500) });
        if (response.status === 200) { ready = true; break; }
      } catch (_) {}
      await sleep(1000);
    }
    assert.equal(ready, true, "Devnet did not become healthy. " + output);

    const configResponse = await fetch(base + "/config.js");
    assert.equal(configResponse.status, 200);
    const configScript = await configResponse.text();
    assert.match(configScript, /"chainId":31338/);
    assert.match(configScript, /"seasonEventEngine":"0x[0-9a-fA-F]{40}"/);
    assert.doesNotMatch(configScript, /0x000000000000000000000000000000000000dEaD/i);

    const readResponse = await fetch(base + "/", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
    });
    assert.equal(readResponse.status, 200);
    assert.equal((await readResponse.json()).result, "0x7a6a");

    const deniedResponse = await fetch(base + "/", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "eth_sendTransaction", params: [] })
    });
    assert.equal((await deniedResponse.json()).error.code, -32601);

    const status = await (await fetch(base + "/api/status")).json();
    assert.equal(status.ready, true);
    assert.equal(status.chainId, 31338);
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([
        new Promise(resolve => child.once("exit", resolve)),
        sleep(12000).then(() => { if (child.exitCode === null) child.kill("SIGKILL"); })
      ]);
    }
  }
});
