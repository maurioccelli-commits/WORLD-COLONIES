const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonLiquidityManager", function () {
  async function fixture(seasonTokenFirst = false, initialWldAmount = ethers.parseEther("100")) {
    const [owner, outsider, treasury] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("MockWLD");
    const tokenA = await Token.deploy();
    const tokenB = await Token.deploy();
    const tokenAIsLower = (await tokenA.getAddress()).toLowerCase() < (await tokenB.getAddress()).toLowerCase();
    const lowerToken = tokenAIsLower ? tokenA : tokenB;
    const upperToken = tokenAIsLower ? tokenB : tokenA;
    const wld = seasonTokenFirst ? upperToken : lowerToken;
    const cly = seasonTokenFirst ? lowerToken : upperToken;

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

    const HookConfig = await ethers.getContractFactory("MockSeasonLiquidityHookConfig");
    const hookConfig = await HookConfig.deploy(
      await poolManager.getAddress(),
      await wld.getAddress(),
      await cly.getAddress()
    );
    const Liquidity = await ethers.getContractFactory("SeasonLiquidityManager");
    const liquidity = await Liquidity.deploy(
      owner.address,
      await wld.getAddress(),
      await clock.getAddress(),
      1,
      await poolManager.getAddress(),
      await positionManager.getAddress(),
      await permit2.getAddress(),
      await hookConfig.getAddress(),
      -887220,
      887220
    );
    await hookConfig.setPoolCreator(await liquidity.getAddress());
    await liquidity.setCreatorTreasury(treasury.address);
    await liquidity.setFeeAutomationKeeper(outsider.address);

    const amount = initialWldAmount;
    if (amount !== 0n) await wld.mint(await liquidity.getAddress(), amount);
    await cly.mint(await liquidity.getAddress(), ethers.parseEther("20000"));

    return { owner, outsider, treasury, wld, cly, clock, poolManager, permit2, positionManager, liquidity, amount };
  }

  async function expectedPrice(liquidity) {
    const wldAddress = (await liquidity.wld()).toLowerCase();
    const clyAddress = (await liquidity.seasonToken()).toLowerCase();
    return wldAddress < clyAddress
      ? 11204554194957227983746387645491n
      : 560227709747861399187319382n;
  }

  async function seed(liquidity) {
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    return liquidity.seedPool(now + 3600);
  }


  it("wires a fresh season manager, all commercial modules, the 20m reserve and production finalizer", async function () {
    const [owner, keeper, creator] = await ethers.getSigners();
    const SeasonManager = await ethers.getContractFactory("SeasonManager");
    const seasonManager = await SeasonManager.deploy(owner.address);
    const latest = await ethers.provider.getBlock("latest");
    const startTime = latest.timestamp + 7200;
    await seasonManager.createSeason("World Colonies Season 2", "WCS2", startTime, 3);
    const seasonId = await seasonManager.seasonCount();
    const season = await seasonManager.seasons(seasonId);

    const Token = await ethers.getContractFactory("MockWLD");
    const wld = await Token.deploy();
    const PoolManager = await ethers.getContractFactory("MockSeasonV4PoolManager");
    const poolManager = await PoolManager.deploy();
    const Permit2 = await ethers.getContractFactory("MockSeasonLiquidityPermit2");
    const permit2 = await Permit2.deploy();
    const PositionManager = await ethers.getContractFactory("MockSeasonV4PositionManager");
    const positionManager = await PositionManager.deploy(await permit2.getAddress());
    const HookConfig = await ethers.getContractFactory("MockSeasonLiquidityHookConfig");
    const hook = await HookConfig.deploy(await poolManager.getAddress(), await wld.getAddress(), season.token);

    const Liquidity = await ethers.getContractFactory("SeasonLiquidityManager");
    const liquidity = await Liquidity.deploy(
      owner.address, await wld.getAddress(), await seasonManager.getAddress(), seasonId,
      await poolManager.getAddress(), await positionManager.getAddress(), await permit2.getAddress(),
      await hook.getAddress(), -887220, 887220
    );
    await hook.setPoolCreator(await liquidity.getAddress());
    await liquidity.setCreatorTreasury(creator.address);
    await liquidity.setFeeAutomationKeeper(keeper.address);

    const reserve = ethers.parseEther("20000000");
    await seasonManager.configureLiquidityTreasury(seasonId, owner.address, reserve);
    await seasonManager.mintLiquidityTreasury(seasonId, reserve);

    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await Land.deploy(owner.address);
    await land.configureSeasonIdentity(seasonId);
    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(
      await land.getAddress(), await seasonManager.getAddress(), seasonId, ethers.parseEther("1")
    );

    const SaleModule = await ethers.getContractFactory("MockLiquiditySaleModule");
    const saleModules = [];
    for (let i = 0; i < 3; i++) {
      const sale = await SaleModule.deploy(await wld.getAddress(), await liquidity.getAddress());
      await liquidity.setSaleModule(await sale.getAddress(), true);
      saleModules.push(sale);
    }
    await liquidity.setSeasonFinalizer(await production.getAddress());
    await production.setLiquidityManager(await liquidity.getAddress());

    expect(await seasonManager.owner()).to.equal(owner.address);
    expect(await liquidity.seasonId()).to.equal(seasonId);
    expect(await liquidity.seasonToken()).to.equal(season.token);
    expect(await liquidity.creatorTreasury()).to.equal(creator.address);
    expect(await liquidity.feeAutomationKeeper()).to.equal(keeper.address);
    expect(await hook.poolCreator()).to.equal(await liquidity.getAddress());
    expect(await liquidity.authorizedSeasonFinalizer()).to.equal(await production.getAddress());
    expect(await production.liquidityManager()).to.equal(await liquidity.getAddress());
    expect(await production.liquidityManagerConfigured()).to.equal(true);

    await seasonManager.setSeasonPrices(seasonId, 1, 1, 1, 1);
    await seasonManager.setSeasonLandPresaleDuration(seasonId, 3600);
    await seasonManager.setSeasonLiquidityManager(seasonId, await liquidity.getAddress());
    await expect(seasonManager.openLandSales(seasonId))
      .to.be.revertedWithCustomError(seasonManager, "LiquidityPoolNotSeeded");

    await wld.mint(await liquidity.getAddress(), ethers.parseEther("1"));
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) - 1800]);
    await ethers.provider.send("evm_mine", []);
    const seedDeadline = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await liquidity.seedPool(seedDeadline);
    expect(await liquidity.poolSeeded()).to.equal(true);
    await seasonManager.openLandSales(seasonId);
    expect(await seasonManager.activeLandSalesSeason()).to.equal(seasonId);
    expect((await seasonManager.seasons(seasonId)).token).to.equal(season.token);
    const seasonToken = await ethers.getContractAt("SeasonToken", season.token);
    expect(await seasonToken.liquidityTreasury()).to.equal(owner.address);
    expect(await seasonToken.liquidityManager()).to.equal(await liquidity.getAddress());
    expect(await seasonToken.liquidityMintCap()).to.equal(reserve);
    expect(await seasonToken.liquidityReleased()).to.equal(ethers.parseEther("20000"));
    expect(await seasonToken.availableLiquidityReserve()).to.equal(reserve - ethers.parseEther("20000"));
    expect(await seasonToken.balanceOf(owner.address)).to.equal(reserve - ethers.parseEther("20000"));
    expect(await seasonToken.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("10000"));

    // A later commercial batch draws only the additional season tokens needed for its WLD-backed LP.
    await wld.mint(await saleModules[0].getAddress(), ethers.parseEther("2"));
    await saleModules[0].report(10, ethers.parseEther("2"));
    const releasedAfterBatch = await seasonToken.liquidityReleased();
    expect(releasedAfterBatch).to.be.greaterThan(ethers.parseEther("20000"));
    expect(await seasonToken.balanceOf(owner.address)).to.equal(reserve - releasedAfterBatch);
    expect(await seasonToken.availableLiquidityReserve()).to.equal(reserve - releasedAfterBatch);
    expect(await liquidity.activePositionTokenId()).to.equal(2n);

    await expect(seasonToken.connect(keeper).releaseLiquidityReserve(ethers.parseEther("1")))
      .to.be.revertedWithCustomError(seasonToken, "OnlyLiquidityManager");
    for (const sale of saleModules) {
      expect(await liquidity.authorizedSaleModule(await sale.getAddress())).to.equal(true);
    }
  });

  it("automatically creates a separate full-range active position for each ready batch and retains unspent WLD", async function () {
    const { owner, outsider, wld, cly, clock, positionManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);

    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const sales = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await sales.getAddress(), true);
    await wld.mint(await sales.getAddress(), ethers.parseEther("0.50"));
    await sales.report(10, ethers.parseEther("0.50"));

    const activeId = await liquidity.activePositionTokenId();
    expect(activeId).to.equal(2n);
    expect(await positionManager.ownerOf(activeId)).to.equal(await liquidity.getAddress());
    expect(await positionManager.getPositionLiquidity(activeId)).to.be.greaterThan(0n);
    expect(await liquidity.pendingBatchWld()).to.be.greaterThanOrEqual(ethers.parseEther("0.25"));
    expect(await liquidity.pendingBatchWld()).to.be.lessThan(ethers.parseEther("0.25") + 10n);
    expect(await liquidity.totalWldDeployedToLiquidity()).to.be.greaterThan(ethers.parseEther("0.7499999999999999"));
    expect(await liquidity.totalWldDeployedToLiquidity()).to.be.lessThanOrEqual(ethers.parseEther("0.75"));
    expect(await liquidity.totalSeasonTokenDeployedToLiquidity()).to.be.greaterThan(ethers.parseEther("14999.9999999999999"));
    expect(await liquidity.totalSeasonTokenDeployedToLiquidity()).to.be.lessThanOrEqual(ethers.parseEther("15000.001"));

    const liquidityBefore = await positionManager.getPositionLiquidity(activeId);
    await liquidity.processPendingLiquidity((await ethers.provider.getBlock("latest")).timestamp + 60);
    expect(await liquidity.activePositionTokenId()).to.equal(activeId);
    expect(await positionManager.getPositionLiquidity(activeId)).to.be.greaterThan(liquidityBefore);
    expect(await liquidity.pendingBatchWld()).to.be.greaterThanOrEqual(ethers.parseEther("0.125"));
    expect(await liquidity.pendingBatchWld()).to.be.lessThan(ethers.parseEther("0.125") + 10n);

    const activeLiquidity = await positionManager.getPositionLiquidity(activeId);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await liquidity.decreaseActiveLiquidity(activeLiquidity / 2n, 0, 0, owner.address, now + 3600);
    expect(await positionManager.getPositionLiquidity(activeId)).to.equal(activeLiquidity - activeLiquidity / 2n);
    await liquidity.connect(outsider).collectDailyFees(0, now + 3600);
  });

  it("pairs later LP contributions at the live pool price rather than the initial seed ratio", async function () {
    const { wld, clock, poolManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);
    const initialSqrtPrice = await poolManager.sqrtPriceX96();
    await poolManager.setSqrtPriceX96(initialSqrtPrice * 2n);

    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const sales = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await sales.getAddress(), true);
    await wld.mint(await sales.getAddress(), ethers.parseEther("0.50"));
    await sales.report(10, ethers.parseEther("0.50"));

    expect(await liquidity.activePositionTokenId()).to.equal(2n);
    // At four times the initial price, the same token inventory pairs with materially less WLD.
    // The unspent WLD remains pending instead of forcing the original 20,000:1 ratio.
    expect(await liquidity.pendingBatchWld()).to.be.greaterThan(ethers.parseEther("0.4"));
  });

  it("processes the final partial remainder at season close into the active position", async function () {
    const { wld, clock, positionManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);
    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const sales = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await sales.getAddress(), true);
    await wld.mint(await sales.getAddress(), ethers.parseEther("0.30"));
    await sales.report(6, ethers.parseEther("0.30"));
    expect(await liquidity.activePositionTokenId()).to.equal(0n);

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.endTime())]);
    await liquidity.finalizeSeasonSales();
    expect(await liquidity.salesFinalized()).to.equal(true);
    expect(await liquidity.activePositionTokenId()).to.equal(2n);
    expect(await positionManager.ownerOf(2)).to.equal(await liquidity.getAddress());
    expect(await liquidity.pendingBatchWld()).to.equal(ethers.parseEther("0.15"));
    expect(await liquidity.totalWldDeployedToLiquidity()).to.be.greaterThan(ethers.parseEther("0.6499999999999999"));
    expect(await liquidity.totalWldDeployedToLiquidity()).to.be.lessThanOrEqual(ethers.parseEther("0.65"));
  });

  it("aggregates parcel, avatar and consumable units in one global ten-unit counter", async function () {
    const { owner, wld, clock, liquidity } = await fixture();
    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const parcels = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    const avatars = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    const consumables = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    for (const reporter of [parcels, avatars, consumables]) {
      await liquidity.setSaleModule(await reporter.getAddress(), true);
      await wld.mint(await reporter.getAddress(), ethers.parseEther("10"));
    }

    await parcels.report(4, ethers.parseEther("0.20"));
    await avatars.report(3, ethers.parseEther("0.15"));
    await consumables.report(3, ethers.parseEther("0.15"));

    expect(await liquidity.totalSalesUnits()).to.equal(10n);
    expect(await liquidity.completedSalesBatches()).to.equal(1n);
    expect(await liquidity.liquidityWldAccrued()).to.equal(0n);
    expect(await liquidity.pendingBatchWld()).to.equal(ethers.parseEther("0.50"));
    expect(await wld.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("100.50"));

    await wld.mint(await parcels.getAddress(), ethers.parseEther("0.75"));
    await parcels.report(15, ethers.parseEther("0.75"));
    expect(await liquidity.totalSalesUnits()).to.equal(25n);
    expect(await liquidity.completedSalesBatches()).to.equal(2n);
    expect(await liquidity.pendingBatchWld()).to.equal(ethers.parseEther("1.00"));
    expect(await liquidity.liquidityWldAccrued()).to.equal(ethers.parseEther("0.25"));
  });

  it("keeps the partial remainder until final season closure, not presale completion", async function () {
    const { wld, clock, liquidity } = await fixture();
    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const parcels = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await parcels.getAddress(), true);
    await wld.mint(await parcels.getAddress(), ethers.parseEther("1"));
    await parcels.report(6, ethers.parseEther("0.30"));

    await expect(liquidity.finalizeSeasonSales())
      .to.be.revertedWithCustomError(liquidity, "SeasonSalesNotEnded");
    expect(await liquidity.totalSalesUnits()).to.equal(6n);
    expect(await liquidity.liquidityWldAccrued()).to.equal(ethers.parseEther("0.30"));

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.endTime())]);
    await liquidity.finalizeSeasonSales();
    expect(await liquidity.salesFinalized()).to.equal(true);
    expect(await liquidity.finalRemainderUnits()).to.equal(6n);
    expect(await liquidity.pendingBatchWld()).to.equal(ethers.parseEther("0.30"));
    await expect(liquidity.finalizeSeasonSales())
      .to.be.revertedWithCustomError(liquidity, "SalesAlreadyFinalized");
    await expect(parcels.report(1, 0))
      .to.be.revertedWithCustomError(liquidity, "SalesAlreadyFinalized");
  });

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

  it("seeds the initial pool during preparation before the presale and season start", async function () {
    const { liquidity, poolManager, clock, positionManager } = await fixture();
    expect((await ethers.provider.getBlock("latest")).timestamp).to.be.lessThan(Number(await clock.startTime()));
    await seed(liquidity);
    expect(await poolManager.initialized()).to.equal(true);
    expect(await liquidity.poolSeeded()).to.equal(true);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());
    expect(await clock.isSeasonActive(1)).to.equal(false);
  });

  it("requires the initial 1 WLD seed to be separately funded from accrued sales liquidity", async function () {
    const { wld, clock, liquidity } = await fixture(false, 0n);
    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const sales = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await sales.getAddress(), true);
    await wld.mint(await sales.getAddress(), ethers.parseEther("0.50"));
    await sales.report(10, ethers.parseEther("0.50"));

    expect(await liquidity.pendingBatchWld()).to.equal(ethers.parseEther("0.50"));
    await expect(seed(liquidity)).to.be.revertedWithCustomError(liquidity, "InsufficientLiquidityFunds");

    await wld.mint(await liquidity.getAddress(), ethers.parseEther("1"));
    await seed(liquidity);
    await clock.setActive(true);
    expect(await liquidity.poolSeeded()).to.equal(true);
    expect(await liquidity.pendingBatchWld()).to.equal(ethers.parseEther("0.50"));
    expect(await wld.balanceOf(await liquidity.getAddress())).to.be.greaterThanOrEqual(ethers.parseEther("0.50"));
  });

  it("initializes a hook-regulated dual-asset WLD/season-token pool and keeps its LP NFT in manager custody", async function () {
    const { owner, wld, cly, clock, poolManager, positionManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);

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
    expect(key.hooks).to.equal(await liquidity.liquidityHook());
    expect(await liquidity.currency0()).to.equal(key.currency0);
    expect(await liquidity.currency1()).to.equal(key.currency1);
    expect(await liquidity.poolFee()).to.equal(3000n);
    expect(await liquidity.poolTickSpacing()).to.equal(60n);
  });

  it("also seeds both assets when the season token sorts before WLD", async function () {
    const { wld, cly, clock, liquidity } = await fixture(true);
    await seed(liquidity);
    await clock.setActive(true);

    expect((await liquidity.currency0()).toLowerCase()).to.equal((await cly.getAddress()).toLowerCase());
    expect(await liquidity.tickLower()).to.equal(-887220n);
    expect(await liquidity.tickUpper()).to.equal(887220n);
    expect(await wld.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("99.5"));
    expect(await cly.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("10000"));
  });

  it("routes token approvals through Permit2 and records the unspent balances", async function () {
    const { wld, cly, clock, permit2, positionManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);

    const token0 = await liquidity.currency0();
    const token1 = await liquidity.currency1();
    expect((await permit2.allowance(await liquidity.getAddress(), token0, await positionManager.getAddress()))[0])
      .to.equal(0n);
    expect((await permit2.allowance(await liquidity.getAddress(), token1, await positionManager.getAddress()))[0])
      .to.equal(0n);
    expect(await wld.allowance(await liquidity.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await cly.allowance(await liquidity.getAddress(), await permit2.getAddress())).to.equal(0n);
    expect(await wld.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("99.5"));
    expect(await cly.balanceOf(await liquidity.getAddress())).to.equal(ethers.parseEther("10000"));
  });

  it("keeps the initial dual-asset position in manager custody and supports increases, withdrawals and fee collection", async function () {
    const { treasury, outsider, wld, cly, clock, positionManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());
    const initialLiquidity = await positionManager.getPositionLiquidity(1);
    expect(initialLiquidity).to.be.greaterThan(0n);

    await wld.mint(await liquidity.getAddress(), 1000);
    await cly.mint(await liquidity.getAddress(), 1000);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await liquidity.increaseLiquidity(25000, 1000, 1000, now + 3600);
    await liquidity.increaseLiquidity(25000, 1000, 1000, now + 3600);
    expect(await positionManager.getPositionLiquidity(1)).to.equal(initialLiquidity + 50000n);

    const beforeWld = await wld.balanceOf(treasury.address);
    const beforeSeasonToken = await cly.balanceOf(treasury.address);
    await liquidity.decreaseLiquidity(50000, 0, 0, treasury.address, now + 3600);
    expect(await positionManager.getPositionLiquidity(1)).to.equal(initialLiquidity);
    expect(await wld.balanceOf(treasury.address)).to.be.greaterThan(beforeWld);
    expect(await cly.balanceOf(treasury.address)).to.be.greaterThan(beforeSeasonToken);
    expect(await positionManager.ownerOf(1)).to.equal(await liquidity.getAddress());

    await liquidity.connect(outsider).collectDailyFees(0, now + 3600);
    expect(await positionManager.getPositionLiquidity(1)).to.equal(initialLiquidity);
  });

  it("collects both LP fee assets from both positions daily, swaps season-token fees in the same pool, and pays the creator", async function () {
    const { treasury, outsider, wld, cly, clock, poolManager, positionManager, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);

    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const sales = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await sales.getAddress(), true);
    await wld.mint(await sales.getAddress(), ethers.parseEther("0.50"));
    await sales.report(10, ethers.parseEther("0.50"));
    const activeId = await liquidity.activePositionTokenId();
    expect(activeId).to.equal(2n);

    const initialWldFees = ethers.parseEther("0.25");
    const initialSeasonFees = ethers.parseEther("100");
    const activeWldFees = ethers.parseEther("0.10");
    const activeSeasonFees = ethers.parseEther("50");
    const totalWldFees = initialWldFees + activeWldFees;
    const totalSeasonFees = initialSeasonFees + activeSeasonFees;
    await wld.mint(await positionManager.getAddress(), totalWldFees);
    await cly.mint(await positionManager.getAddress(), totalSeasonFees);
    const wldIsCurrency0 = (await liquidity.currency0()).toLowerCase() === (await wld.getAddress()).toLowerCase();
    await positionManager.accrueFees(1, wldIsCurrency0 ? initialWldFees : initialSeasonFees, wldIsCurrency0 ? initialSeasonFees : initialWldFees);
    await positionManager.accrueFees(activeId, wldIsCurrency0 ? activeWldFees : activeSeasonFees, wldIsCurrency0 ? activeSeasonFees : activeWldFees);
    await wld.mint(await poolManager.getAddress(), totalSeasonFees);

    const beforeCreator = await wld.balanceOf(treasury.address);
    const beforeManagerSeasonToken = await cly.balanceOf(await liquidity.getAddress());
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    const preview = await liquidity.connect(outsider).collectDailyFees.staticCall(totalSeasonFees, deadline);
    expect(preview[0]).to.equal(totalWldFees);
    expect(preview[1]).to.equal(totalSeasonFees);
    expect(preview[2]).to.equal(totalSeasonFees);
    await expect(liquidity.collectDailyFees(totalSeasonFees, deadline)).to.be.revertedWithCustomError(liquidity, "UnauthorizedFeeAutomationKeeper");
    await liquidity.connect(outsider).collectDailyFees(totalSeasonFees, deadline);
    expect(await wld.balanceOf(treasury.address)).to.equal(beforeCreator + totalWldFees + totalSeasonFees);
    expect(await cly.balanceOf(await liquidity.getAddress())).to.equal(beforeManagerSeasonToken);
    expect(await liquidity.lastFeeCollectionAt()).to.be.greaterThan(0n);
    expect(await poolManager.lastSwapCurrency0()).to.equal(await liquidity.currency0());
    expect(await poolManager.lastSwapCurrency1()).to.equal(await liquidity.currency1());
    expect(await poolManager.lastSwapHook()).to.equal(await liquidity.liquidityHook());
    expect(await poolManager.lastSwapFee()).to.equal(3000n);
    expect(await poolManager.lastSwapTickSpacing()).to.equal(60n);
    await expect(liquidity.connect(outsider).collectDailyFees(totalSeasonFees, deadline)).to.be.revertedWithCustomError(liquidity, "FeeCollectionTooEarly");
    await ethers.provider.send("evm_increaseTime", [24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
    const nextDeadline = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await liquidity.connect(outsider).collectDailyFees(0, nextDeadline);
  });
  it("rejects initial pool seeding once the official season has started", async function () {
    const { clock, liquidity } = await fixture();
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.startTime())]);
    await ethers.provider.send("evm_mine", []);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(liquidity.seedPool(now + 3600))
      .to.be.revertedWithCustomError(liquidity, "SeasonNotActive");
  });

  it("allows only the configured lifecycle keeper to perform the fixed one-time seed", async function () {
    const { owner, outsider, liquidity } = await fixture();
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(liquidity.connect(outsider).seedPool(now + 3600))
      .to.be.revertedWithCustomError(liquidity, "OwnableUnauthorizedAccount");
    await expect(liquidity.connect(outsider).setSeedAutomationKeeper(outsider.address))
      .to.be.revertedWithCustomError(liquidity, "OwnableUnauthorizedAccount").withArgs(outsider.address);
    await liquidity.connect(owner).setSeedAutomationKeeper(outsider.address);
    await liquidity.connect(outsider).seedPool(now + 3600);
    expect(await liquidity.poolSeeded()).to.equal(true);
    await expect(liquidity.connect(outsider).seedPool(now + 3600))
      .to.be.revertedWithCustomError(liquidity, "PoolAlreadySeeded");
  });

  it("protects pending sales-funded liquidity from post-season residual withdrawals", async function () {
    const { owner, treasury, wld, cly, clock, liquidity } = await fixture();
    await seed(liquidity);
    const Reporter = await ethers.getContractFactory("MockLiquiditySaleModule");
    const sales = await Reporter.deploy(await wld.getAddress(), await liquidity.getAddress());
    await liquidity.setSaleModule(await sales.getAddress(), true);
    await wld.mint(await sales.getAddress(), ethers.parseEther("0.30"));
    await sales.report(6, ethers.parseEther("0.30"));

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await clock.endTime())]);
    await liquidity.finalizeSeasonSales();
    const accrued = await liquidity.liquidityWldAccrued();
    const pending = await liquidity.pendingBatchWld();
    const protectedWld = accrued + pending;
    // Half of the 0.30 WLD remainder was deployed into the LP position;
    // the other half remains in the manager as pending WLD and must be protected.
    expect(protectedWld).to.equal(ethers.parseEther("0.15"));
    expect(await liquidity.totalWldDeployedToLiquidity()).to.equal(ethers.parseEther("0.65"));
    expect(await liquidity.totalWldDeployedToLiquidity()).to.be.lessThanOrEqual(ethers.parseEther("100.15"));
    const wldBalance = await wld.balanceOf(await liquidity.getAddress());
    // The fixture pre-funds 100 WLD; 0.50 WLD seeds the mock LP and 0.15 WLD remains protected from sales.
    expect(wldBalance).to.equal(ethers.parseEther("99.65"));
    await expect(liquidity.withdrawResidual(await wld.getAddress(), treasury.address, wldBalance))
      .to.be.revertedWithCustomError(liquidity, "ProtectedLiquidityFunds");
    await expect(liquidity.withdrawResidual(await cly.getAddress(), treasury.address, 1))
      .to.be.revertedWithCustomError(liquidity, "ProtectedLiquidityFunds");
    expect(await liquidity.pendingBatchWld()).to.equal(protectedWld);
    expect(await liquidity.owner()).to.equal(owner.address);
  });

  it("locks residual liquidity during the season and allows recovery only after it ends", async function () {
    const { treasury, wld, cly, clock, liquidity } = await fixture();
    await seed(liquidity);
    await clock.setActive(true);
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
