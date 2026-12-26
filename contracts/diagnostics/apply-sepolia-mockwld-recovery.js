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
    const mintEvents = await existingMock.queryFilter(
      existingMock.filters.Transfer(ethers.ZeroAddress, deployer.address), 0, "latest"
    );
    const mintedToDeployer = mintEvents.reduce((sum, event) => sum + event.args.value, 0n);
    if (mintedToDeployer !== expectedSupply) {
      throw new Error("Existing MockWLD mint history does not match the expected one-million-token allocation. No new token will be created.");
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
