const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("GasReserve", function () {
  async function fixture() {
    const [safe, dev, keeper, outsider] = await ethers.getSigners();
    const operator = "0x000000000000000000000000000000000000dEaD";
    const Token = await ethers.getContractFactory("MockWLD");
    const wld = await Token.deploy();
    const Adapter = await ethers.getContractFactory("MockWldNativeEthAdapter");
    const adapter = await Adapter.deploy(await wld.getAddress());
    const Reserve = await ethers.getContractFactory("GasReserve");
    const minimum = ethers.parseEther("0.001");
    const target = ethers.parseEther("0.0015");
    const reserve = await Reserve.deploy(
      safe.address, await wld.getAddress(), dev.address, operator, keeper.address,
      await adapter.getAddress(), minimum, target,
      ethers.parseEther("10"), ethers.parseEther("30"), 60
    );
    await wld.mint(dev.address, ethers.parseEther("100"));
    await wld.connect(dev).approve(await reserve.getAddress(), ethers.parseEther("100"));
    await adapter.fund({ value: ethers.parseEther("2") });
    await ethers.provider.send("hardhat_setBalance", [operator, "0x0"]);
    return { safe, dev, operator, keeper, outsider, wld, adapter, reserve, minimum, target };
  }

  it("stores fixed ETH thresholds without an oracle", async function () {
    const { reserve, minimum, target } = await fixture();
    expect(await reserve.minimumOperatorEth()).to.equal(minimum);
    expect(await reserve.targetOperatorEth()).to.equal(target);
    expect(reserve.interface.hasFunction("ethUsdFeed")).to.equal(false);
  });

  it("automatically pulls WLD only from the configured Development treasury", async function () {
    const { reserve, dev, outsider, keeper, wld } = await fixture();
    const amount = ethers.parseEther("1");
    await wld.mint(outsider.address, amount);
    await wld.connect(outsider).approve(await reserve.getAddress(), amount);
    const devBefore = await wld.balanceOf(dev.address);
    const outsiderBefore = await wld.balanceOf(outsider.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await reserve.connect(keeper).refill(amount, ethers.parseEther("0.0015"), now + 100);
    expect(await wld.balanceOf(dev.address)).to.equal(devBefore - amount);
    expect(await wld.balanceOf(outsider.address)).to.equal(outsiderBefore);
    expect(await wld.balanceOf(await reserve.getAddress())).to.equal(0n);
  });

  it("fails closed when Development treasury has not approved the reserve allowance", async function () {
    const { reserve, dev, keeper } = await fixture();
    const token = await ethers.getContractAt("MockWLD", await reserve.wld());
    await token.connect(dev).approve(await reserve.getAddress(), 0);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(reserve.connect(keeper).refill(
      ethers.parseEther("1"), ethers.parseEther("0.0015"), now + 100
    )).to.be.revertedWithCustomError(reserve, "InsufficientWldBudget");
  });

  it("does not refill while operator balance is at or above the fixed ETH minimum", async function () {
    const { reserve, operator, keeper } = await fixture();
    await ethers.provider.send("hardhat_setBalance", [operator, ethers.toQuantity(ethers.parseEther("0.001"))]);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(reserve.connect(keeper).refill(
      ethers.parseEther("1"), ethers.parseEther("0.0015"), now + 100
    )).to.be.revertedWithCustomError(reserve, "BelowThresholdNotMet");
  });

  it("swaps WLD to native ETH and tops the operator up to the fixed ETH target", async function () {
    const { reserve, operator, keeper, adapter, wld, dev, target } = await fixture();
    const before = await ethers.provider.getBalance(operator);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await reserve.connect(keeper).refill(ethers.parseEther("1"), target, now + 300);
    expect(await ethers.provider.getBalance(operator) - before).to.equal(target);
    expect(await adapter.lastRecipient()).to.equal(await reserve.getAddress());
    expect(await wld.balanceOf(await reserve.getAddress())).to.equal(0n);
    expect(await wld.balanceOf(dev.address)).to.equal(ethers.parseEther("99"));
  });

  it("does not let the Keeper forward native ETH already held by the reserve", async function () {
    const { reserve, safe, operator, keeper, target } = await fixture();
    const donated = ethers.parseEther("0.01");
    await safe.sendTransaction({ to: await reserve.getAddress(), value: donated });
    const operatorBefore = await ethers.provider.getBalance(operator);
    const now = (await ethers.provider.getBlock("latest")).timestamp;

    await reserve.connect(keeper).refill(
      ethers.parseEther("1"), target, now + 300
    );

    expect(await ethers.provider.getBalance(operator) - operatorBefore).to.equal(target);
    expect(await ethers.provider.getBalance(await reserve.getAddress())).to.equal(donated);
  });

  it("lets the Safe update fixed ETH minimum and target", async function () {
    const { reserve, safe, keeper } = await fixture();
    const nextMin = ethers.parseEther("0.002");
    const nextTarget = ethers.parseEther("0.003");
    await reserve.connect(safe).setConfiguration(
      keeper.address, await reserve.adapter(), nextMin, nextTarget,
      ethers.parseEther("10"), ethers.parseEther("30"), 60
    );
    expect(await reserve.minimumOperatorEth()).to.equal(nextMin);
    expect(await reserve.targetOperatorEth()).to.equal(nextTarget);
  });

  it("lets the Safe return unused WLD only to the original Development treasury", async function () {
    const { reserve, safe, dev, outsider, wld } = await fixture();
    const amount = ethers.parseEther("2");
    await wld.connect(dev).transfer(await reserve.getAddress(), amount);
    const devBefore = await wld.balanceOf(dev.address);
    await reserve.connect(safe).setPaused(true);
    await reserve.connect(safe).recoverWldToDevelopment(amount);
    expect(await wld.balanceOf(dev.address)).to.equal(devBefore + amount);
    expect(await wld.balanceOf(await reserve.getAddress())).to.equal(0n);
    await expect(reserve.connect(outsider).recoverWldToDevelopment(amount))
      .to.be.revertedWithCustomError(reserve, "OwnableUnauthorizedAccount");
  });

  it("lets the Safe sweep retained native ETH only to the fixed operator", async function () {
    const { reserve, safe, operator } = await fixture();
    const amount = ethers.parseEther("0.01");
    await safe.sendTransaction({ to: await reserve.getAddress(), value: amount });
    await reserve.connect(safe).setPaused(true);
    const before = await ethers.provider.getBalance(operator);
    await reserve.connect(safe).sweepNativeEthToOperator();
    expect(await ethers.provider.getBalance(operator)).to.equal(before + amount);
    expect(await ethers.provider.getBalance(await reserve.getAddress())).to.equal(0n);
  });

  it("rejects unauthorized keepers and paused execution", async function () {
    const { reserve, outsider, safe, keeper } = await fixture();
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(reserve.connect(outsider).refill(1, 1, now + 100))
      .to.be.revertedWithCustomError(reserve, "NotKeeper");
    await reserve.connect(safe).setPaused(true);
    await expect(reserve.connect(keeper).refill(1, 1, now + 100))
      .to.be.revertedWithCustomError(reserve, "Paused");
  });
});
