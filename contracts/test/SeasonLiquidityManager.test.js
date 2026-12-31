const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonLiquidityManager", function () {
  async function fixture() {
    const [owner, outsider, treasury] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("MockWLD");
    const wld = await Token.deploy();
    const Cly = await ethers.getContractFactory("MockSeasonLiquidityToken");
    const cly = await Cly.deploy();

    const Clock = await ethers.getContractFactory("MockSeasonLiquidityClock");
    const clock = await Clock.deploy(owner.address, await cly.getAddress());
    const currentTime = (await ethers.provider.getBlock("latest")).timestamp;
    await clock.setStartTime(currentTime + 1800);
    await clock.setEndTime(currentTime + 3600);

    const PoolManager = await ethers.getContractFactory("MockSeasonV4PoolManager");
    const poolManager = await PoolManager.deploy();
    const Permit2 = await ethers.getContractFactory("MockSeasonLiquidityPermit2");
    const permit2 = await Permit2.deploy();
    const PositionManager = await ethers.getContractFactory("MockSeasonV4PositionManager");
    const positionManager = await PositionManager.deploy(await permit2.getAddress());

    const Liquidity = await ethers.getContractFactory("SeasonLiquidityManager");
    const liquidity = await Liquidity.deploy(
      owner.address,
      await wld.getAddress(),
      await cly.getAddress(),
      await clock.getAddress(),
      1,
      await poolManager.getAddress(),
      await positionManager.getAddress(),
      await permit2.getAddress()
    );

    const amount = ethers.parseEther("100");
    await wld.mint(await liquidity.getAddress(), amount);
    await cly.configureLiquidityTreasury(await liquidity.getAddress(), amount);
    await liquidity.setParcelSale(owner.address);
    await liquidity.recordParcelLiquidity(amount);

    return { owner, outsider, treasury, wld, cly, clock, poolManager, permit2, positionManager, liquidity, amount };
  }

  async function expectedPrice(liquidity) {
    const wldAddress = (await liquidity.wld()).toLowerCase();
    const clyAddress = (await liquidity.cly()).toLowerCase();
    return wldAddress < clyAddress
      ? 11204554194957227983746387645491n
      : 560227709747861399187319382n;
  }

  async function seed(liquidity) {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    return liquidity.seedPool(
      3000, 60, -887220, 887220, await expectedPrice(liquidity), 100000,
      1000, 1000, now + 3600
    );
  }

  it("allows the owner to cancel after presale and recover unseeded WLD before season end", async function () {
    const { treasury, wld, clock, liquidity } = await fixture();
    const amount = ethers.parseEther("100");
    await expect(liquidity.recoverUnseededFunds(await wld.getAddress(), treasury.address, amount))
      .to.be.revertedWithCustomError(liquidity, "SeasonNotEnded");
    await expect(liquidity.cancelUnseededPool())
      .to.be.revertedWithCustomError(liquidity, "SeedCancellationNotAvailable");

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.startTime())]);
    await liquidity.cancelUnseededPool();
    await liquidity.recoverUnseededFunds(await wld.getAddress(), treasury.address, amount);
    expect(await wld.balanceOf(treasury.address)).to.equal(amount);
    expect(await liquidity.poolSeeded()).to.equal(false);
    expect(await liquidity.seedCancelled()).to.equal(true);
    await expect(seed(liquidity)).to.be.revertedWithCustomError(liquidity, "SeedAlreadyCancelled");
  });

  it("allows recovery at season end even if cancellation was not called", async function () {
    const { treasury, wld, clock, liquidity } = await fixture();
    const amount = ethers.parseEther("100");
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.endTime())]);
    await liquidity.recoverUnseededFunds(await wld.getAddress(), treasury.address, amount);
    expect(await wld.balanceOf(treasury.address)).to.equal(amount);
  });

  it("cannot seed the first position with WLD outside the parcel-sales allocation", async function () {
    const { wld, cly, clock, liquidity } = await fixture();
    await wld.mint(await liquidity.getAddress(), ethers.parseEther("10"));
    await clock.setActive(true);
    const wldMax = ethers.parseEther("101");
    const clyMax = ethers.parseEther("1");
    const wldIsToken0 = (await wld.getAddress()).toLowerCase() < (await cly.getAddress()).toLowerCase();
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(liquidity.seedPool(
      3000, 60, -887220, 887220, await expectedPrice(liquidity), 100000,
      wldIsToken0 ? wldMax : clyMax,
      wldIsToken0 ? clyMax : wldMax,
      now + 3600
    )).to.be.revertedWithCustomError(liquidity, "InsufficientParcelLiquidity");
  });

  it("cannot seed the first position with CLY outside the approved treasury mint", async function () {
    const { wld, cly, clock, liquidity } = await fixture();
    await cly.mint(await liquidity.getAddress(), ethers.parseEther("10"));
    await clock.setActive(true);
    const wldMax = ethers.parseEther("1");
    const clyMax = ethers.parseEther("101");
    const wldIsToken0 = (await wld.getAddress()).toLowerCase() < (await cly.getAddress()).toLowerCase();
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(liquidity.seedPool(
      3000, 60, -887220, 887220, await expectedPrice(liquidity), 100000,
      wldIsToken0 ? wldMax : clyMax,
      wldIsToken0 ? clyMax : wldMax,
      now + 3600
    )).to.be.revertedWithCustomError(liquidity, "InsufficientTreasuryCLY");
  });

  it("seeds the initial pool during the open presale before the season becomes active", async function () {
    const { liquidity, poolManager, clock, positionManager } = await fixture();
    await clock.setPresaleOpen(true);
    await seed(liquidity);
    expect(await poolManager.initialized()).to.equal(true);
    expect(await liquidity.poolSeeded()).to.equal(true);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());
    expect(await clock.isSeasonActive(1)).to.equal(false);
  });

  it("initializes one hookless WLD/CLY pool and keeps its LP NFT in manager custody", async function () {
    const { owner, wld, cly, clock, poolManager, positionManager, liquidity } = await fixture();
    await clock.setActive(true);
    await seed(liquidity);

    expect(await liquidity.poolSeeded()).to.equal(true);
    expect(await liquidity.positionTokenId()).to.equal(1n);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());
    expect(await poolManager.initialized()).to.equal(true);
    expect(await poolManager.sqrtPriceX96()).to.equal(await expectedPrice(liquidity));

    const key = await poolManager.poolKey();
    expect(key.currency0.toLowerCase()).to.equal(
      (await wld.getAddress()).toLowerCase() < (await cly.getAddress()).toLowerCase()
        ? (await wld.getAddress()).toLowerCase()
        : (await cly.getAddress()).toLowerCase()
    );
    expect(key.hooks).to.equal(ethers.ZeroAddress);
    expect(await liquidity.currency0()).to.equal(key.currency0);
    expect(await liquidity.currency1()).to.equal(key.currency1);
    expect(await liquidity.poolFee()).to.equal(3000n);
    expect(await liquidity.poolTickSpacing()).to.equal(60n);
  });

  it("routes token approvals through Permit2 and records the unspent balances", async function () {
    const { wld, cly, clock, permit2, positionManager, liquidity } = await fixture();
    await clock.setActive(true);
    await seed(liquidity);

    const token0 = await liquidity.currency0();
    const token1 = await liquidity.currency1();
    expect((await permit2.allowance(await liquidity.getAddress(), token0, await positionManager.getAddress()))[0])
      .to.equal(0n);
    expect((await permit2.allowance(await liquidity.getAddress(), token1, await positionManager.getAddress()))[0])
      .to.equal(0n);
    expect(await wld.allowance(await liquidity.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await cly.allowance(await liquidity.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await wld.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("100") - 500n);
    expect(await cly.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("100") - 500n);
  });

  it("keeps custody of the LP NFT and supports future top-ups, withdrawals and fee collection", async function () {
    const { owner, treasury, wld, cly, clock, positionManager, liquidity } = await fixture();
    await clock.setActive(true);
    await seed(liquidity);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());
    expect(await positionManager.getPositionLiquidity(1)).to.equal(100000n);

    await wld.mint(await liquidity.getAddress(), 1000);
    await cly.mint(await liquidity.getAddress(), 1000);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await liquidity.increaseLiquidity(50000, 1000, 1000, now + 3600);
    expect(await positionManager.getPositionLiquidity(1)).to.equal(150000n);

    const beforeWld = await wld.balanceOf(treasury.address);
    const beforeCly = await cly.balanceOf(treasury.address);
    await liquidity.decreaseLiquidity(50000, 0, 0, treasury.address, now + 3600);
    expect(await positionManager.getPositionLiquidity(1)).to.equal(100000n);
    expect(await wld.balanceOf(treasury.address)).to.be.greaterThan(beforeWld);
    expect(await cly.balanceOf(treasury.address)).to.be.greaterThan(beforeCly);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());

    await liquidity.collectFees(treasury.address, now + 3600);
    expect(await positionManager.getPositionLiquidity(1)).to.equal(100000n);
  });

  it("rejects non-owner seeding, invalid ranges, and a second pool initialization", async function () {
    const { owner, outsider, clock, liquidity } = await fixture();
    await clock.setActive(true);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(liquidity.connect(outsider).seedPool(3000, 60, -120, 120, 2n ** 96n, 100000, 1000, 1000, now + 3600))
      .to.be.revertedWithCustomError(liquidity, "OwnableUnauthorizedAccount");
    await expect(liquidity.seedPool(3000, 60, -100, 120, await expectedPrice(liquidity), 100000, 1000, 1000, now + 3600))
      .to.be.revertedWithCustomError(liquidity, "InvalidPoolConfiguration");
    await expect(liquidity.seedPool(3000, 60, -120, 120, 2n ** 96n, 100000, 1000, 1000, now + 3600))
      .to.be.revertedWithCustomError(liquidity, "InvalidPoolConfiguration");
    await expect(liquidity.seedPool(10000, 200, -120, 120, 2n ** 96n, 100000, 1000, 1000, now + 3600))
      .to.be.revertedWithCustomError(liquidity, "InvalidPoolConfiguration");
    await expect(liquidity.seedPool(3000, 10, -120, 120, 2n ** 96n, 100000, 1000, 1000, now + 3600))
      .to.be.revertedWithCustomError(liquidity, "InvalidPoolConfiguration");
    await seed(liquidity);
    await expect(liquidity.cancelUnseededPool()).to.be.revertedWithCustomError(liquidity, "PoolAlreadySeeded");
    await expect(seed(liquidity)).to.be.revertedWithCustomError(liquidity, "PoolAlreadySeeded");
  });

  it("locks residual liquidity during the season and allows recovery only after it ends", async function () {
    const { treasury, wld, cly, clock, liquidity } = await fixture();
    await clock.setActive(true);
    await seed(liquidity);
    await expect(liquidity.withdrawResidual(await wld.getAddress(), treasury.address, 100))
      .to.be.revertedWithCustomError(liquidity, "SeasonNotEnded");

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.endTime())]);
    await liquidity.withdrawResidual(await wld.getAddress(), treasury.address, 100);
    expect(await wld.balanceOf(treasury.address)).to.equal(100n);
    await expect(liquidity.withdrawResidual(ethers.ZeroAddress, treasury.address, 1))
      .to.be.revertedWithCustomError(liquidity, "InvalidResidualToken");
    await expect(liquidity.connect(treasury).withdrawResidual(await cly.getAddress(), treasury.address, 1))
      .to.be.revertedWithCustomError(liquidity, "OwnableUnauthorizedAccount");
  });
});
