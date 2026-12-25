"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const config = fs.readFileSync(path.join(root, "contracts/hardhat.config.js"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "contracts/package.json"), "utf8"));
const deploy = fs.readFileSync(path.join(__dirname, "deploy.js"), "utf8");
const verify = fs.readFileSync(path.join(__dirname, "verify-sepolia.js"), "utf8");
const deployEntry = fs.readFileSync(path.join(__dirname, "deploy-ethereum-sepolia.js"), "utf8");
const verifyEntry = fs.readFileSync(path.join(__dirname, "verify-ethereum-sepolia.js"), "utf8");

test("Ethereum Sepolia is configured with its own RPC and canonical chain ID", () => {
  assert.match(config, /ethereumSepolia:\s*\{/);
  assert.match(config, /ETHEREUM_SEPOLIA_RPC_URL/);
  assert.match(config, /chainId:\s*11155111/);
});

test("Ethereum Sepolia has separate deploy and read-only verification entry points", () => {
  assert.equal(packageJson.scripts["deploy:ethereum-sepolia"], "hardhat run scripts/deploy-ethereum-sepolia.js --network ethereumSepolia");
  assert.equal(packageJson.scripts["verify:ethereum-sepolia"], "hardhat run scripts/verify-ethereum-sepolia.js --network ethereumSepolia");
  assert.match(deployEntry, /EXPECTED_SEPOLIA_CHAIN_ID = "11155111"/);
  assert.match(deployEntry, /REQUIRE_ADMIN_OWNER_ADDRESS = "true"/);
  assert.match(deployEntry, /REQUIRE_TREASURY_ADDRESSES = "true"/);
  assert.match(deploy, /DEVELOPMENT_TREASURY_ADDRESS and CREATOR_TREASURY_ADDRESS are required/);
  assert.match(deploy, /chainId === 11155111 \? "Ethereum Sepolia" : "World Chain Sepolia"/);
  assert.match(deploy, /ADMIN_OWNER_ADDRESS is required for the Ethereum Sepolia deployment/);
  assert.match(verifyEntry, /EXPECTED_SEPOLIA_CHAIN_ID = "11155111"/);
  assert.match(verify, /EXPECTED_WLD_TOKEN_ADDRESS/);
  assert.doesNotMatch(verify, /EXPECTED_MOCK_WLD_ADDRESS/);
  assert.match(verify, /chainId === 11155111 \? "Ethereum Sepolia" : "World Chain Sepolia"/);
  assert.match(deploy, /chainId !== expectedSepoliaChainId/);
  assert.match(verify, /chainId !== expectedSepoliaChainId/);
});

test("the existing World Chain Sepolia flow remains the default and is not silently redirected", () => {
  assert.match(config, /worldchainSepolia:[\s\S]*chainId:\s*4801/);
  assert.match(deploy, /EXPECTED_SEPOLIA_CHAIN_ID \|\| 4801/);
  assert.match(verify, /EXPECTED_SEPOLIA_CHAIN_ID \|\| 4801/);
});
