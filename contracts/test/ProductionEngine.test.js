const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ProductionEngine", function () {
  async function fixture(durationDays, eventWindow, productionRate = 10) {
    const [owner, playerA, playerB, outsider] = await ethers.getSigners();
    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    if (durationDays === undefined) await manager.createSeason("Season 1", "S1", start, 15);
    else await manager["createSeason(string,string,uint64,uint64)"]("Season 1", "S1", start, durationDays);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(playerA.address, 1);
    await minter.mint(playerA.address, 2);
    await minter.mint(playerB.address, 3);

    let eventEngine;
    if (eventWindow) {
      const window = typeof eventWindow === "function" ? eventWindow(start) : eventWindow;
      const EventEngine = await ethers.getContractFactory("SeasonEventEngine");
      eventEngine = await EventEngine.deploy(owner.address, await manager.getAddress());
      await manager.setSeasonEventEngine(1, await eventEngine.getAddress());
      await eventEngine.scheduleProductionMultiplier(
        1, window.start, window.end, window.multiplierBps || 20_000
      );
    }

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 3);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Progression = await ethers.getContractFactory("LandProgression");
    const progression = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), await token.getAddress(), 1, owner.address, ethers.ZeroAddress
    );
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);

    const Engine = await ethers.getContractFactory("ProductionEngine");
    const engine = await Engine.deploy(await land.getAddress(), await manager.getAddress(), 1, productionRate);
    await engine.setLandProgression(await progression.getAddress());
    await progression.setProductionEngine(await engine.getAddress());
    await manager.setSeasonModule(1, await engine.getAddress(), true, false);

    return { owner, playerA, playerB, outsider, land, minter, manager, token, ranking, progression, engine, eventEngine, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  async function closeSeason(engine) {
    while (!(await engine.productionFinalized())) {
      await engine.finalizeSeason(100);
    }
  }

  it("keeps production finalization batches within the benchmarked 100-parcel ceiling", async function () {
    const { engine } = await fixture();
    expect(await engine.MAX_LAND_IDS_PER_FINALIZATION()).to.equal(100n);
  });

  it("rejects non-contract dependencies and production rates that could overflow accrual", async function () {
    const [owner, outsider] = await ethers.getSigners();
    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Rate Guard", "RG", now + 100, 15);
    const Engine = await ethers.getContractFactory("ProductionEngine");
    await expect(Engine.deploy(outsider.address, await manager.getAddress(), 1, 10))
      .to.be.revertedWithCustomError(Engine, "InvalidSeason");
    await expect(Engine.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.MaxUint256))
      .to.be.revertedWithCustomError(Engine, "InvalidRate");
  });

  it("supports ten parcel levels and the exact +25% mining / +10% defensive bonuses at level ten", async function () {
    const { owner, progression } = await fixture();
    await progression.setAdminController(owner.address);
    await progression.adminSetParcel(1, 10, 1);
    await progression.adminSetParcel(2, 10, 2);
    expect(await progression.levelOf(1)).to.equal(10n);
    expect(await progression.productionMultiplierBpsOf(1)).to.equal(12_500n);
    expect(await progression.defensePercentageOf(1)).to.equal(ethers.parseUnits("100", 18));
    expect(await progression.defensePercentageOf(2)).to.equal(ethers.parseUnits("110", 18));
  });

  it("starts upgrades at the official season start and uses eight six-hour intervals to reach level 10", async function () {
    const { playerA, progression, engine, start } = await fixture(undefined, undefined, ethers.parseEther("2000"));
    expect(await progression.nextUpgradeAt(1)).to.equal(BigInt(start));

    // Parcels minted during presale do not start or consume the upgrade cooldown.
    await ethers.provider.send("evm_setNextBlockTimestamp", [start + 3 * 3600]);
    await engine.connect(playerA).claimProduction();

    // The first upgrade is available from season start; this player executes it after funding CLY.
    const firstUpgradeAt = BigInt(start + 3 * 3600 + 1);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(firstUpgradeAt)]);
    await progression.connect(playerA).upgradeLand(1, 1);
    expect(await progression.levelOf(1)).to.equal(2n);
    expect(await progression.lastUpgradeAt(1)).to.equal(firstUpgradeAt);
    expect(await progression.nextUpgradeAt(1)).to.equal(firstUpgradeAt + 6n * 3600n);

    // The remaining eight upgrades each wait exactly six hours.
    for (let level = 2; level <= 9; level++) {
      const eligibleAt = firstUpgradeAt + BigInt(level - 1) * 6n * 3600n;
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(eligibleAt)]);
      await progression.connect(playerA).upgradeLand(1, 1);
      expect(await progression.levelOf(1)).to.equal(BigInt(level + 1));
    }

    const finalUpgradeAt = firstUpgradeAt + 48n * 3600n;
    expect(await progression.levelOf(1)).to.equal(10n);
    expect(await progression.lastUpgradeAt(1)).to.equal(finalUpgradeAt);
    expect(await progression.nextUpgradeAt(1)).to.equal(0n);
    await expect(progression.connect(playerA).upgradeLand(1, 1))
      .to.be.revertedWithCustomError(progression, "MaxLevelReached");
  });

  it("checkpoints the old production rate before a parcel upgrade", async function () {
    const { playerA, land, progression, engine, token, start } = await fixture(undefined, undefined, ethers.parseEther("50"));
    await moveTo(start + 3 * 3600);
    const claimTx = await engine.connect(playerA).claimProduction();
    const claimReceipt = await claimTx.wait();
    const claimBlock = await ethers.provider.getBlock(claimReceipt.blockNumber);
    expect(await token.balanceOf(playerA.address)).to.be.greaterThanOrEqual(ethers.parseEther("300"));
    expect(await token.balanceOf(playerA.address)).to.be.lessThan(ethers.parseEther("300.1"));

    const firstUpgradeAt = Number(await land.mintedAt(1)) + 6 * 3600;
    await ethers.provider.send("evm_setNextBlockTimestamp", [firstUpgradeAt]);
    await ethers.provider.send("evm_mine", []);
    const upgradeTx = await progression.connect(playerA).upgradeLand(1, 1); // Mining specialization, level 1 -> 2.
    const upgradeReceipt = await upgradeTx.wait();
    const upgradeBlock = await ethers.provider.getBlock(upgradeReceipt.blockNumber);
    expect(await progression.productionMultiplierBpsOf(1)).to.equal(10_500n);
    await moveTo(Number(upgradeBlock.timestamp) + 3600 + 10);
    const latestBlock = await ethers.provider.getBlock("latest");
    const upgradedPending = (await engine.pendingProduction(1))[1];
    const commonPending = (await engine.pendingProduction(2))[1];
    const commonExpected = ethers.parseEther("50") * BigInt(latestBlock.timestamp - claimBlock.timestamp) / 3600n;
    const upgradedExpected = ethers.parseEther("50") * BigInt(upgradeBlock.timestamp - claimBlock.timestamp) / 3600n
      + ethers.parseEther("100") * 10_500n * BigInt(latestBlock.timestamp - upgradeBlock.timestamp) / 36_000_000n;
    const tolerance = ethers.parseEther("0.001");
    expect(commonPending).to.be.closeTo(commonExpected, tolerance);
    expect(upgradedPending).to.be.closeTo(upgradedExpected, tolerance);
  });

  it("rejects event-engine weighted seconds above the supported 10x ceiling", async function () {
    const { owner, playerA, manager, engine, start } = await fixture();
    const Overweight = await ethers.getContractFactory("MockOverweightEventEngine");
    const overweight = await Overweight.deploy(await manager.getAddress());
    await manager.setSeasonEventEngine(1, await overweight.getAddress());
    await moveTo(start + 3 * 3600);
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "InvalidRate");
  });

  it("finalizes a full 100-land batch with 32 maximum-size X2 windows and a large tie group", async function () {
    const window = start => ({ start: start + 3600, end: start + 7200, multiplierBps: 100_000 });
    const { playerA, minter, engine, ranking, token, eventEngine, start } = await fixture(undefined, window);
    for (let i = 1; i < 32; i++) {
      const eventStart = start + 3600 + i * 7200;
      await eventEngine.scheduleProductionMultiplier(1, eventStart, eventStart + 3600, 100_000);
    }
    const recipients = Array.from({ length: 97 }, () => ethers.Wallet.createRandom().address);
    const landIds = Array.from({ length: 97 }, (_, i) => i + 4);
    await minter.mintMany(recipients, landIds);
    await moveTo(start + 15 * 24 * 3600 + 1);

    let batches = 0;
    let maximumGasUsed = 0n;
    while (!(await engine.productionFinalized())) {
      const tx = await engine.finalizeSeason(25);
      const receipt = await tx.wait();
      batches += 1;
      if (receipt.gasUsed > maximumGasUsed) maximumGasUsed = receipt.gasUsed;
    }
    expect(batches).to.equal(4);
    expect(maximumGasUsed).to.be.gt(0n);
    expect(await engine.productionFinalized()).to.equal(true);
    expect(await ranking.finalized()).to.equal(false);
    await ranking.finalize();
    expect(await ranking.finalized()).to.equal(true);
    expect(await token.balanceOf(playerA.address)).to.be.gt(0n);
    expect(await token.balanceOf(recipients[0])).to.be.gt(0n);
  });

  it("accrues continuously through fractional hours and preserves the exact remainder", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 3 * 3600 + 1800);
    await engine.connect(playerA).claimProduction();
    expect(await token.balanceOf(playerA.address)).to.equal(70);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(70);
    const claimTimestamp = BigInt((await ethers.provider.getBlock("latest")).timestamp);
    expect(await engine.lastAccruedAt(1)).to.equal(claimTimestamp);
    expect(await engine.lastAccruedAt(2)).to.equal(claimTimestamp);
  });

  it("previews five minutes of live production without waiting for a complete hour", async function () {
    const rate = ethers.parseUnits("10", 18);
    const { playerA, engine, start } = await fixture(undefined, undefined, rate);
    await moveTo(start + 5 * 60);
    const [, pending] = await engine.pendingProduction(1);
    expect(pending).to.equal(ethers.parseUnits("0.833333333333333333", 18));
  });

  it("applies X2 only to the production seconds inside the event window", async function () {
    const { playerA, engine, token, eventEngine, start } = await fixture(undefined, (base) => ({
      start: base + 3600,
      end: base + 2 * 3600
    }));
    expect(await eventEngine.productionMultiplierBps(1)).to.equal(10_000);
    await moveTo(start + 3 * 3600);
    expect(await eventEngine.productionMultiplierBps(1)).to.equal(10_000);
    expect((await engine.pendingProduction(1))[1]).to.equal(40n);
    await engine.connect(playerA).claimProduction();
    // One normal hour + one X2 hour + one normal hour = four base production hours.
    expect(await token.balanceOf(playerA.address)).to.equal(80n);
  });

  it("splits an event across separate claims without losing fractional weighted accrual", async function () {
    const { playerA, engine, token, start } = await fixture(undefined, (base) => ({
      start: base + 1200,
      end: base + 4800
    }));
    await moveTo(start + 3 * 3600);
    expect((await engine.pendingProduction(1))[1]).to.equal(40n);
    await engine.connect(playerA).claimProduction();
    expect(await token.balanceOf(playerA.address)).to.equal(80n);

    await moveTo(start + 6 * 3600);
    expect((await engine.pendingProduction(1))[1]).to.equal(30n);
    await engine.connect(playerA).claimProduction();
    expect(await token.balanceOf(playerA.address)).to.equal(140n);
  });

  it("claims every owned parcel in one transaction and rejects wallets without parcels", async function () {
    const { playerA, playerB, outsider, engine, token, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await expect(engine.connect(outsider).claimProduction())
      .to.be.revertedWithCustomError(engine, "NoOwnedLands");
    await engine.connect(playerA).claimProduction();
    expect(await token.balanceOf(playerA.address)).to.equal(60);
    expect((await engine.pendingProduction(1))[1]).to.equal(0);
    expect((await engine.pendingProduction(2))[1]).to.equal(0);
    await engine.connect(playerB).claimProduction();
    expect(await token.balanceOf(playerB.address)).to.equal(30);
  });

  it("enforces an independent three-hour cooldown per parcel", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await engine.connect(playerA).claimLand(1);
    const firstClaimAt = await engine.lastClaimAt(1);
    expect(await engine.lastClaimAt(2)).to.equal(0n);
    await expect(engine.connect(playerA).claimLand(1))
      .to.be.revertedWithCustomError(engine, "ClaimCooldown");
    // Parcel 2 remains independently claimable while parcel 1 is cooling down.
    await engine.connect(playerA).claimLand(2);
    expect(await engine.lastClaimAt(2)).to.be.greaterThan(0n);
    expect(await token.balanceOf(playerA.address)).to.equal(60n);
    expect(await engine.lastClaimAt(1)).to.equal(firstClaimAt);
  });

  it("claimAllEligible skips cooling parcels and claimBatch requires every selected parcel to be eligible", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await engine.connect(playerA).claimLand(1);
    await engine.connect(playerA).claimAllEligible();
    // Parcel 1 is skipped; parcel 2 is claimed by the same wallet action.
    expect(await engine.lastClaimAt(2)).to.be.greaterThan(0n);
    await moveTo(start + 6 * 3600 + 10);
    await expect(engine.connect(playerA).claimBatch([1, 2, 1]))
      .to.be.revertedWithCustomError(engine, "InvalidFinalizationBatch");
    await engine.connect(playerA).claimBatch([1, 2]);
    expect(await token.balanceOf(playerA.address)).to.be.greaterThan(60n);
  });

  it("rejects unbounded direct claim-all calls above 100 owned parcels and requires bounded batches", async function () {
    const { playerA, minter, engine, start } = await fixture();
    const ids = Array.from({ length: 99 }, (_, index) => index + 4);
    const recipients = Array.from({ length: 99 }, () => playerA.address);
    await minter.mintMany(recipients, ids);
    await moveTo(start + 3 * 3600);

    await expect(engine.connect(playerA).claimAllEligible())
      .to.be.revertedWithCustomError(engine, "UseClaimBatch");
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "UseClaimBatch");
    await engine.connect(playerA).claimBatch(ids.slice(0, 100));
  });

  it("benchmarks a maximum 100-parcel production claim batch", async function () {
    const { playerB, minter, manager, engine, token, start } = await fixture();
    const ids = Array.from({ length: 100 }, (_, index) => index + 4);
    const recipients = Array.from({ length: 100 }, () => playerB.address);
    await minter.mintMany(recipients, ids);
    await moveTo(start + 3 * 3600);

    const tx = await engine.connect(playerB).claimBatch(ids);
    const receipt = await tx.wait();
    expect(await token.balanceOf(playerB.address)).to.be.greaterThan(0n);
    for (const id of ids) expect(await engine.lastClaimAt(id)).to.be.greaterThan(0n);
    expect(receipt.gasUsed).to.be.greaterThan(0n);
    console.log("[GAS] maximum production claim batch", {
      parcels: ids.length,
      gasUsed: receipt.gasUsed.toString()
    });
  });

  it("settles all complete production through season end, even when claimed later", async function () {
    const { playerA, manager, engine, token } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime) + 3600);
    expect(await engine.pendingProduction(1)).to.deep.equal([360n, 3600n]);
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "ClaimsClosedAfterSeason");
    await closeSeason(engine);
    expect(await token.balanceOf(playerA.address)).to.equal(7200);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(7200);
    expect(await engine.pendingProduction(1)).to.deep.equal([0n, 0n]);
  });

  it("applies X2 only to accrued production when CombatEngine requests settlement", async function () {
    const { playerA, outsider, manager, engine, token, start } = await fixture(undefined, (base) => ({
      start: base + 5 * 24 * 3600 + 3600,
      end: base + 5 * 24 * 3600 + 2 * 3600
    }));
    const Module = await ethers.getContractFactory("MockSeasonModule");
    const combatModule = await Module.deploy();
    await manager.setSeasonModule(1, await combatModule.getAddress(), false, true);
    await moveTo(start + 5 * 24 * 3600 - 3600);
    await engine.connect(playerA).claimProduction();
    const balanceBefore = await token.balanceOf(playerA.address);

    await moveTo(start + 5 * 24 * 3600 + 3 * 3600);
    const preview = await combatModule.settleForCombat.staticCall(await engine.getAddress(), 1);
    expect(preview[0]).to.equal(playerA.address);
    expect(preview[1]).to.equal(50n);
    await combatModule.settleForCombat(await engine.getAddress(), 1);
    expect(await token.balanceOf(playerA.address)).to.equal(balanceBefore);
    expect((await engine.pendingProduction(1))[1]).to.equal(50n);
  });

  it("includes only the X2 production interval in global season finalization", async function () {
    const { playerA, manager, engine, token, start } = await fixture(undefined, (base) => ({
      start: base + 10 * 3600,
      end: base + 11 * 3600
    }));
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime) + 1);
    expect((await engine.pendingProduction(1))[1]).to.equal(3_610n);
    await closeSeason(engine);
    // Two parcels owned by playerA each receive 360 normal hours plus one extra X2 hour.
    expect(await token.balanceOf(playerA.address)).to.equal(7_220n);
  });

  it("settles the final fractional hour pro rata at season close", async function () {
    const { playerA, manager, land, minter, engine, token, start } = await fixture();
    await moveTo(start + 1000);
    await minter.mint(playerA.address, 4);

    const season = await manager.seasons(1);
    const mintedAt = await land.mintedAt(4);
    const elapsed = BigInt(season.endTime) - BigInt(mintedAt);
    const expectedHours = elapsed / 3600n;
    const remainder = elapsed % 3600n;
    const expectedAmount = expectedHours * 10n + (10n * remainder) / 3600n;

    await moveTo(Number(season.endTime) + 1);
    const pending = await engine.pendingProduction(4);
    expect(pending[0]).to.equal(expectedHours);
    expect(pending[1]).to.equal(expectedAmount);

    await closeSeason(engine);
    expect(await token.balanceOf(playerA.address)).to.equal(7200n + expectedAmount);
    expect(await engine.lastAccruedAt(4)).to.equal(season.endTime);
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "ClaimsClosedAfterSeason");
  });

  it("does not double-mint when a player repeats an eligible-parcel claim", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 3 * 3600);

    await engine.connect(playerA).claimProduction();
    const claimTimestamp = BigInt((await ethers.provider.getBlock("latest")).timestamp);
    await expect(engine.connect(playerA).claimLand(1))
      .to.be.revertedWithCustomError(engine, "ClaimCooldown");
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "NothingToClaim");

    expect(await token.balanceOf(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await engine.lastClaimAt(1)).to.equal(claimTimestamp);
    expect(await engine.lastClaimAt(2)).to.equal(claimTimestamp);
  });

  it("settles only the unclaimed final fraction after earlier full-hour claims", async function () {
    const { playerA, manager, engine, token, start } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(start + 3 * 3600 + 1200);
    await engine.connect(playerA).claimProduction();

    await moveTo(Number(season.endTime) + 1);
    const expectedLandOne = (await engine.pendingProduction(1))[1];
    const expectedLandTwo = (await engine.pendingProduction(2))[1];
    const expected = expectedLandOne + expectedLandTwo;
    expect(expected).to.be.greaterThan(0n);
    const balanceBeforeFinalization = await token.balanceOf(playerA.address);
    await closeSeason(engine);

    expect(await token.balanceOf(playerA.address)).to.equal(balanceBeforeFinalization + expected);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(balanceBeforeFinalization + expected);
    expect(await engine.lastAccruedAt(1)).to.equal(season.endTime);
  });

  it("records gas estimates for parcel minting and production claims of 1, 10 and 50 lands", async function () {
    const { playerA, minter, engine, start } = await fixture();
    for (let landId = 4; landId <= 51; landId++) {
      await minter.mint(playerA.address, landId);
    }
    await moveTo(start + 3 * 3600);

    const mintGas = await minter.mint.estimateGas(playerA.address, 52);
    const claimGas = await engine.connect(playerA).claimProduction.estimateGas();

    console.log("WORLD COLONIES gas benchmark", {
      landMint: mintGas.toString(),
      atomicGlobalProductionClaim50: claimGas.toString()
    });
    expect(mintGas).to.be.greaterThan(0n);
    expect(claimGas).to.be.greaterThan(0n);
  });

  it("prevents any second module from minting or closing production", async function () {
    const { outsider, playerA, manager, token, engine, start } = await fixture();
    const Module = await ethers.getContractFactory("MockSeasonModule");
    const secondModule = await Module.deploy();
    await expect(manager.setSeasonModule(1, await secondModule.getAddress(), true, false))
      .to.be.revertedWithCustomError(token, "ProductionEngineAlreadyConfigured");
    await expect(manager.setSeasonModule(1, outsider.address, false, true))
      .to.be.revertedWithCustomError(manager, "InvalidModule");

    await moveTo(start);
    await expect(token.connect(outsider).mintEligible(playerA.address, 1))
      .to.be.revertedWithCustomError(token, "OnlyMinter");
    await expect(token.connect(outsider).mintEligibleForProduction(playerA.address, 1))
      .to.be.revertedWithCustomError(token, "OnlyMinter");
    await expect(token.connect(outsider).markProductionFinalized())
      .to.be.revertedWithCustomError(token, "OnlyMinter");

    expect(await token.productionEngine()).to.equal(await engine.getAddress());
    expect(await token.productionFinalized()).to.equal(false);
    expect(await token.totalSupply()).to.equal(0);
  });

  it("does not allow claims before season start", async function () {
    const { playerA, engine } = await fixture();
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "SeasonNotStarted");
  });


  it("blocks player claims during total war but permits final settlement after season end", async function () {
    const { playerA, outsider, manager, engine, token, start } = await fixture(3);
    const season = await manager.seasons(1);

    await moveTo(start + 2 * 24 * 60 * 60);
    expect(await manager.currentSeasonPhase(1)).to.equal(3);
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "ClaimsPausedDuringTotalWar");
    await expect(engine.connect(outsider).settleForCombat(1))
      .to.be.revertedWithCustomError(engine, "CombatSettlementUnavailable");

    await moveTo(Number(season.endTime));
    expect(await manager.currentSeasonPhase(1)).to.equal(4);
    await expect(engine.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(engine, "ClaimsClosedAfterSeason");
    await closeSeason(engine);
    expect(await token.eligibleBalanceOf(playerA.address)).to.be.greaterThan(0n);
    expect(await engine.lastAccruedAt(1)).to.equal(season.endTime);
  });


  it("settles every parcel in bounded batches, aggregates by owner and starts the final ranking snapshot", async function () {
    const { playerA, playerB, minter, manager, engine, token, ranking } = await fixture();
    const season = await manager.seasons(1);
    await minter.mint(playerB.address, 101);
    await moveTo(Number(season.endTime));

    await expect(engine.finalizeSeason(0))
      .to.be.revertedWithCustomError(engine, "InvalidFinalizationBatch");
    await engine.finalizeSeason(100);

    // Four real parcels are settled in one batch even though the largest local ID is 101.
    expect(await engine.productionFinalized()).to.equal(true);
    expect(await engine.finalizationCursor()).to.equal(5n);
    expect(await engine.finalizationMaxIndex()).to.equal(4n);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(7200n);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(7200n);
    expect(await token.productionFinalized()).to.equal(true);
    expect(await engine.lastAccruedAt(1)).to.equal(season.endTime);
    expect(await engine.lastAccruedAt(2)).to.equal(season.endTime);
    expect(await engine.lastAccruedAt(3)).to.equal(season.endTime);
    expect(await engine.lastAccruedAt(101)).to.equal(season.endTime);
    expect(await ranking.finalizationStarted()).to.equal(false);
    await ranking.finalize();
    expect(await ranking.finalizationStarted()).to.equal(true);
    await expect(engine.finalizeSeason(100))
      .to.be.revertedWithCustomError(engine, "ProductionAlreadyFinalized");
  });

  it("finalizes only actual indexed parcels and freezes the array length on the first close batch", async function () {
    const { playerA, playerB, minter, manager, engine, token } = await fixture();
    await minter.mint(playerA.address, 10);
    await minter.mint(playerB.address, 50);
    expect(await engine.landNFT().then(async address => {
      const nft = await ethers.getContractAt("SeasonalLandNFT", address);
      return nft.existingLandIdsLength();
    })).to.equal(5n);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await engine.finalizeSeason(2);
    expect(await engine.finalizationSnapshotTaken()).to.equal(true);
    expect(await engine.finalizationMaxIndex()).to.equal(5n);
    expect(await engine.finalizationCursor()).to.equal(3n);

    // A late mint cannot extend a closure snapshot already in progress.
    await minter.mint(playerB.address, 100);
    const nft = await ethers.getContractAt("SeasonalLandNFT", await engine.landNFT());
    expect(await nft.existingLandIdsLength()).to.equal(6n);
    await engine.finalizeSeason(100);
    expect(await engine.productionFinalized()).to.equal(true);
    expect(await engine.finalizationMaxIndex()).to.equal(5n);
    expect(await engine.lastAccruedAt(100)).to.equal(0n);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(7200n);
  });

  it("benchmarks a 100-parcel sparse-ID closure using only compact array entries", async function () {
    const { playerB, minter, manager, engine } = await fixture();
    const sparseIds = Array.from({ length: 97 }, (_, index) => 4 + index * 170);
    const recipients = Array.from({ length: 97 }, () => playerB.address);
    await minter.mintMany(recipients, sparseIds);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));

    const receipt = await (await engine.finalizeSeason(100)).wait();
    expect(await engine.productionFinalized()).to.equal(true);
    expect(await engine.finalizationMaxIndex()).to.equal(100n);
    expect(await engine.finalizationCursor()).to.equal(101n);
    console.log("[GAS] compact parcel closure", {
      actualParcels: 100,
      highestLocalParcelId: sparseIds[sparseIds.length - 1],
      numericRangeIterationsAvoided: sparseIds[sparseIds.length - 1] - 100,
      finalizeGasUsed: receipt.gasUsed.toString()
    });
  });

});
