"use strict";
const assert = require("node:assert/strict");
require("./refresh-coordinator.js");
const create = globalThis.WCRefreshCoordinator.create;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

(async function () {
  const coordinator = create({ timeoutMs: 100, retries: 0 });
  let calls = 0;
  const sharedTask = async () => { calls += 1; await sleep(15); return "ok"; };
  const [a, b] = await Promise.all([coordinator.run("balance", sharedTask), coordinator.run("balance", sharedTask)]);
  assert.equal(a, "ok");
  assert.equal(b, "ok");
  assert.equal(calls, 1, "equivalent concurrent requests must be coalesced");
  assert.equal(coordinator.getState("balance").state, "fresh");

  let attempts = 0;
  const retrying = create({ timeoutMs: 100, retries: 1, retryDelayMs: 1 });
  const value = await retrying.run("ranking", async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary");
    return 42;
  });
  assert.equal(value, 42);
  assert.equal(attempts, 2);
  assert.equal(retrying.getState("ranking").state, "fresh");

  const partial = await retrying.runMany({
    parcels: async () => "ready",
    feed: async () => { throw new Error("offline"); }
  });
  assert.equal(partial.complete, false, "partial failures must not be reported as complete");
  assert.equal(partial.results.find(x => x.key === "parcels").status, "fulfilled");
  assert.equal(partial.results.find(x => x.key === "feed").status, "rejected");

  const timed = create({ timeoutMs: 5, retries: 0 });
  await assert.rejects(timed.run("slow", () => sleep(30)), error => error.code === "REFRESH_TIMEOUT");
  assert.equal(timed.getState("slow").state, "error");

  const stale = create({ timeoutMs: 100, retries: 0 });
  let release;
  const pending = stale.run("session", () => new Promise(resolve => { release = resolve; }));
  await sleep(0);
  stale.invalidate();
  release("old-session");
  assert.equal(await pending, "old-session");
  assert.equal(stale.getState("session").state, "pending", "invalidated results must not restore stale state");

  console.log("Refresh coordinator tests passed: coalescing, retry, partial failure, timeout, stale invalidation.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
