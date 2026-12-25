const test = require("node:test");
const assert = require("node:assert/strict");
const config = require("../src/config");

test("Devnet configuration stays isolated from production chain settings", () => {
  assert.equal(config.CHAIN_ID, 31338);
  assert.equal(config.DEPLOYMENT_FILE, "/tmp/devnet-deployment.json");
  assert.ok(config.CONTRACTS.endsWith("/contracts"));
  assert.ok(config.WEB.endsWith("/web"));
});
