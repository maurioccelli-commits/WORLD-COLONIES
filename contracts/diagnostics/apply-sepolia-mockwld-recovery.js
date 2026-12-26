"use strict";

const fs = require("node:fs");
const path = require("node:path");

const target = path.resolve("source/contracts/scripts/deploy.js");
const source = fs.readFileSync(target, "utf8");

const original = `  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }`;

const recovery = `  const reuseExistingMockWld = process.env.REUSE_EXISTING_MOCK_WLD === "true";
  const expectedExistingMockWldAddress = process.env.EXPECTED_REUSED_MOCK_WLD_ADDRESS;
  if (reuseExistingMockWld) {
    if (!wldAddress || !expectedExistingMockWldAddress ||
        !ethers.isAddress(wldAddress) || !ethers.isAddress(expectedExistingMockWldAddress) ||
        wldAddress.toLowerCase() !== expectedExistingMockWldAddress.toLowerCase()) {
      throw new Error("Existing MockWLD recovery requires WLD_TOKEN_ADDRESS and an identical EXPECTED_REUSED_MOCK_WLD_ADDRESS.");
    }
    const code = await ethers.provider.getCode(wldAddress);
    if (code === "0x") throw new Error("The configured existing MockWLD address has no contract code.");
    const existingMock = new ethers.Contract(wldAddress, [
      "function name() view returns (string)",
      "function symbol() view returns (string)",
      "function decimals() view returns (uint8)",
      "function totalSupply() view returns (uint256)",
      "function balanceOf(address) view returns (uint256)",
      "event Transfer(address indexed from, address indexed to, uint256 value)"
    ], ethers.provider);
    const [name, symbol, decimals, totalSupply, deployerBalance] = await Promise.all([
      existingMock.name(), existingMock.symbol(), existingMock.decimals(),
      existingMock.totalSupply(), existingMock.balanceOf(deployer.address)
    ]);
    const expectedSupply = ethers.parseUnits("1000000", 18);
    if (name !== "Mock WLD" || symbol !== "mWLD" || Number(decimals) !== 18 ||
        totalSupply !== expectedSupply || deployerBalance !== expectedSupply) {
      throw new Error("Existing MockWLD does not match the expected name, symbol, decimals, supply and deployer balance. No new token will be created.");
    }
    const scanFromBlock = Number(process.env.MOCKWLD_SCAN_FROM_BLOCK || "38881000");
    const scanToBlock = Number(process.env.MOCKWLD_SCAN_TO_BLOCK || "38881670");
    const latestBlock = await ethers.provider.getBlockNumber();
    if (!Number.isSafeInteger(scanFromBlock) || !Number.isSafeInteger(scanToBlock) ||
        scanFromBlock < 0 || scanToBlock < scanFromBlock || scanToBlock > latestBlock) {
      throw new Error("Invalid existing MockWLD mint-history scan block range.");
    }
    const mintFilter = existingMock.filters.Transfer(ethers.ZeroAddress, null);
    let mintedTotal = 0n;
    let mintedToDeployer = 0n;
    let mintEventCount = 0;
    let deployerMintEventCount = 0;
    for (let fromBlock = scanFromBlock; fromBlock <= scanToBlock; fromBlock += 10) {
      const toBlock = Math.min(fromBlock + 9, scanToBlock);
      const logs = await ethers.provider.getLogs({
        address: wldAddress,
        fromBlock,
        toBlock,
        topics: mintFilter.topics
      });
      for (const log of logs) {
        const parsed = existingMock.interface.parseLog(log);
        if (!parsed) throw new Error("Could not decode an existing MockWLD mint event.");
        const recipient = parsed.args.to;
        const amount = parsed.args.value;
        mintedTotal += amount;
        mintEventCount++;
        if (recipient.toLowerCase() === deployer.address.toLowerCase()) {
          mintedToDeployer += amount;
          deployerMintEventCount++;
        }
      }
    }
    if (mintedTotal !== expectedSupply || mintedToDeployer !== expectedSupply ||
        mintEventCount !== 1 || deployerMintEventCount !== 1) {
      throw new Error("Existing MockWLD mint history does not match exactly one one-million-token mint to the deployer in the configured scan range. No new token will be created.");
    }
    wld = wldAddress;
    mockWldAddress = wldAddress;
    console.log("Reusing verified existing MockWLD; no token deployment or mint will be repeated.");
  } else if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    const code = await ethers.provider.getCode(wldAddress);
    if (code === "0x") throw new Error("WLD_TOKEN_ADDRESS has no contract code.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }`;

const occurrences = source.split(original).length - 1;
if (occurrences !== 1) {
  throw new Error(`Expected exactly one original MockWLD deployment block; found ${occurrences}. Refusing to alter deployment source.`);
}

fs.writeFileSync(target, source.replace(original, recovery), "utf8");
console.log("Recovery guard applied to the pinned deployment source. No blockchain action was performed.");
