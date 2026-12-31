const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("GasReserve", function () {
  async function fixture() {
    const [safe, dev, keeper, outsider] = await ethers.getSigners();
    const operator = "0x000000000000000000000000000000000000dEaD";
    const Token = await ethers.getContractFactory("MockWLD");
    const wld = await Token.deploy();
    const Oracle = await ethers.getContractFactory("MockEthUsdFeed");
    const oracle = await Oracle.deploy(2000n * 10n ** 6n);
    const Adapter = await ethers.getContractFactory("MockWldNativeEthAdapter");
    const adapter = await Adapter.deploy(await wld.getAddress());
    const Reserve = await ethers.getContractFactory("GasReserve");
    const reserve = await Reserve.deploy(
      safe.address, await wld.getAddress(), dev.address, operator.address, keeper.address,
      await oracle.getAddress(), await adapter.getAddress(),
      2_000_000, 3_000_000, ethers.parseEther("10"), ethers.parseEther("30"), 60
    );
    await wld.mint(dev.address, ethers.parseEther("100"));
    await wld.connect(dev).approve(await reserve.getAddress(), ethers.parseEther("100"));
    await reserve.connect(dev).fundFromDevelopment(ethers.parseEther("20"));
    await adapter.fund({ value: ethers.parseEther("2") });
    await ethers.provider.send("hardhat_setBalance", [operator.address, "0x0"]);
    return { safe, dev, operator, keeper, outsider, wld, oracle, adapter, reserve };
  }

  it("accepts funding only from the configured development treasury", async function () {
    const { reserve, outsider } = await fixture();
    await expect(reserve.connect(outsider).fundFromDevelopment(1))
      .to.be.revertedWithCustomError(reserve, "NotDevelopmentTreasury");
  });

  it("does not refill while operator balance is at or above USD 2", async function () {
    const { reserve, operator, keeper } = await fixture();
    await ethers.provider.send("hardhat_setBalance", [operator, "0x1000000000000000"]); // above USD 2
    await expect(reserve.connect(keeper).refill(
      ethers.parseEther("1"), 1, (await ethers.provider.getBlock("latest")).timestamp + 100
    )).to.be.revertedWithCustomError(reserve, "BelowThresholdNotMet");
  });

  it("swaps WLD to native ETH and tops operator up to the USD 3 target", async function () {
    const { reserve, operator, keeper, adapter, wld } = await fixture();
    const before = await ethers.provider.getBalance(operator.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await reserve.connect(keeper).refill(
      ethers.parseEther("1"), ethers.parseEther("0.0015"), now + 300
    );
    const after = await ethers.provider.getBalance(operator.address);
    expect(after - before).to.equal(ethers.parseEther("0.0015"));
    expect(await adapter.lastRecipient()).to.equal(await reserve.getAddress());
    expect(await wld.balanceOf(await reserve.getAddress())).to.equal(ethers.parseEther("19"));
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


  it("rejects a failed Witnet update status", async function () {
    const { reserve, oracle, keeper } = await fixture();
    await oracle.setStatus(400);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(reserve.connect(keeper).refill(
      ethers.parseEther("1"), ethers.parseEther("0.0015"), now + 100
    )).to.be.revertedWithCustomError(reserve, "StaleOrInvalidOracle");
  });

  it("rejects stale oracle data", async function () {
    const { reserve, oracle, keeper } = await fixture();
    await oracle.setUpdatedAt(1);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(reserve.connect(keeper).refill(
      ethers.parseEther("1"), 1, now + 100
    )).to.be.revertedWithCustomError(reserve, "StaleOrInvalidOracle");
  });
});
