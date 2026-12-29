"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openDeploymentJournal } = require("./season-deployment-journal");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "world-colonies-journal-"));
  const filePath = path.join(dir, "season.json");
  const state = { chainId: 4801, seasonId: 9, manager: "0x0000000000000000000000000000000000000001", adminOwner: "0x0000000000000000000000000000000000000002" };
  return { dir, filePath, state, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("journal persists deployment identity and per-step state atomically", async () => {
  const f = fixture();
  const provider = { getCode: async () => "0x" };
  const signer = { address: f.state.adminOwner };
  const journal = await openDeploymentJournal({ ...f.state, ethers: {}, provider, signer, filePath: f.filePath });
  journal.recordStep("manager:setModule", { status: "confirmed", txHash: "0xabc" });
  const saved = JSON.parse(fs.readFileSync(f.filePath, "utf8"));
  assert.equal(saved.identity.chainId, "4801");
  assert.equal(saved.steps["manager:setModule"].status, "confirmed");
  journal.close();
  f.cleanup();
});

test("journal refuses to resume under a different season identity", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  first.close();
  await assert.rejects(() => openDeploymentJournal({ ...args, seasonId: 10 }), /identidad del journal no coincide/);
  f.cleanup();
});

test("journal prevents concurrent use", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  await assert.rejects(() => openDeploymentJournal(args), /otro proceso utilizando el journal/);
  first.close();
  f.cleanup();
});

test("journal can be reopened after a clean close", async () => {
  const f = fixture();
  const args = { ...f.state, ethers: {}, provider: { getCode: async () => "0x" }, signer: { address: f.state.adminOwner }, filePath: f.filePath };
  const first = await openDeploymentJournal(args);
  first.close();
  const second = await openDeploymentJournal(args);
  assert.equal(second.snapshot().identity.seasonId, "9");
  second.close();
  f.cleanup();
});
