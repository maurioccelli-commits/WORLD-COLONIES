const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonManager and SeasonToken", function () {
  async function deployFixture() {
    const [owner, _producer, _combat, playerA, playerB, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    const tx = await manager.createSeason("World Colonies Season 1", "WCS1", start);
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => {
      try { return manager.interface.parseLog(log); } catch { return null; }
    }).find(parsed => parsed && parsed.name === "SeasonCreated");
    const token = await ethers.getContractAt("SeasonToken", event.args.token);
    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 3);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());
    const Module = await ethers.getContractFactory("MockSeasonModule");
    const producer = await Module.deploy();
    const combat = await Module.deploy();
    await manager.setSeasonModule(1, await producer.getAddress(), true, false);
    await manager.setSeasonModule(1, await combat.getAddress(), false, true);
    return { owner, producer, combat, playerA, playerB, outsider, manager, token, ranking, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("creates a unique token and fixes a 15-day immutable season window", async function () {
    const { manager, token, start } = await deployFixture();
    const season = await manager.seasons(1);
    expect(season.token).to.equal(await token.getAddress());
    expect(season.startTime).to.equal(BigInt(start));
    expect(season.endTime - season.startTime).to.equal(15n * 24n * 60n * 60n);
    expect(await manager.seasonState(1)).to.equal(1);
    expect(await manager.seasonCount()).to.equal(1);
  });

  it("does not allow overlapping seasons or retroactive start times", async function () {
    const { manager } = await deployFixture();
    const season = await manager.seasons(1);
    await expect(manager.createSeason("Overlap", "OVL", Number(season.endTime) - 1))
      .to.be.revertedWithCustomError(manager, "SeasonOverlap");
    const latest = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(manager.createSeason("Now", "NOW", latest))
      .to.be.revertedWithCustomError(manager, "InvalidStartTime");
    const past = latest - 1;
    await expect(manager.createSeason("Past", "PST", past))
      .to.be.revertedWithCustomError(manager, "InvalidStartTime");
  });

  it("opens parcel sales exactly three days before the season start", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 5 * 24 * 60 * 60;
    await manager.createSeason("Presale", "PRE", start);
    await manager.openLandSales(1);

    expect(await manager.LAND_PRESALE_DURATION()).to.equal(3n * 24n * 60n * 60n);
    await moveTo(start - 3 * 24 * 60 * 60 - 1);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(false);

    await moveTo(start - 3 * 24 * 60 * 60);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);

    await moveTo(start);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(false);
  });

  it("configures an independent parcel presale duration for each season", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const startOne = now + 10 * 86400;
    await manager["createSeason(string,string,uint64,uint64)"]("Custom Presale 1", "CP1", startOne, 12);
    await manager.setLandPresaleDuration(1, 12 * 3600);
    expect(await manager.landPresaleDurationOf(1)).to.equal(12n * 3600n);
    await manager.openLandSales(1);

    await moveTo(startOne - 12 * 3600 - 2);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(false);
    await manager.setSeasonPrices(1, 11, 12, 13, 14);
    await moveTo(startOne - 12 * 3600);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);
    await expect(manager.setSeasonPrices(1, 21, 22, 23, 24))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");
    await expect(manager.setLandPresaleDuration(1, 86400))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");

    const startTwo = startOne + 12 * 86400;
    await manager["createSeason(string,string,uint64,uint64)"]("Custom Presale 2", "CP2", startTwo, 30);
    await manager.setLandPresaleDuration(2, 0);
    expect(await manager.landPresaleDurationOf(2)).to.equal(0n);
    await moveTo(startOne);
    await expect(manager.setLandPresaleDuration(1, 86400))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");
  });

  it("routes sale proceeds to the current season, then the next scheduled season", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 100);
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", first.endTime);

    expect(await manager.nextSeasonForSale()).to.equal(1);
    await moveTo(Number(first.endTime));
    expect(await manager.nextSeasonForSale()).to.equal(2);

    const second = await manager.seasons(2);
    await moveTo(Number(second.endTime));
    expect(await manager.nextSeasonForSale()).to.equal(0);
  });

  it("rejects ranking contracts that are not bound to this season and manager", async function () {
    const [owner, eoa] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Ranking Binding", "RB", now + 100);
    await expect(manager.setSeasonRankingEngine(1, eoa.address))
      .to.be.revertedWithCustomError(manager, "InvalidRankingEngine");

    const otherManager = await Manager.deploy(owner.address);
    await otherManager.createSeason("Other Ranking", "OR", now + 100);
    const Ranking = await ethers.getContractFactory("RankingEngine");
    const foreignRanking = await Ranking.deploy(await otherManager.getAddress(), 1, 30);
    await expect(manager.setSeasonRankingEngine(1, await foreignRanking.getAddress()))
      .to.be.revertedWithCustomError(manager, "InvalidRankingEngine");
  });

  it("rejects externally owned accounts as privileged token modules", async function () {
    const [owner, eoa] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Module Safety", "SAFE", now + 100);
    await expect(manager.setSeasonModule(1, eoa.address, true, false))
      .to.be.revertedWithCustomError(manager, "InvalidModule");
    await expect(manager.setSeasonModule(1, eoa.address, false, true))
      .to.be.revertedWithCustomError(manager, "InvalidModule");
  });

  it("allows only a capped pre-season administrative mint to the fixed liquidity treasury", async function () {
    const { owner, playerA, outsider, manager, token, start } = await deployFixture();
    const cap = ethers.parseUnits("1000000", 18);
    await expect(manager.connect(outsider).configureLiquidityTreasury(1, playerA.address, cap))
      .to.be.revertedWithCustomError(manager, "OwnableUnauthorizedAccount");

    await manager.configureLiquidityTreasury(1, playerA.address, cap);
    await manager.mintLiquidityTreasury(1, ethers.parseUnits("400000", 18));
    expect(await token.balanceOf(playerA.address)).to.equal(ethers.parseUnits("400000", 18));
    expect(await token.liquidityTreasury()).to.equal(playerA.address);
    expect(await token.liquidityMinted()).to.equal(ethers.parseUnits("400000", 18));
    expect(await token.totalSupply()).to.equal(ethers.parseUnits("400000", 18));
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(0n);
    expect(await token.rankingScoreOf(playerA.address)).to.equal(0n);
    await expect(manager.mintLiquidityTreasury(1, ethers.parseUnits("600001", 18)))
      .to.be.revertedWithCustomError(token, "LiquidityMintCapExceeded");

    await moveTo(start);
    await expect(manager.mintLiquidityTreasury(1, 1))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");
    await expect(manager.configureLiquidityTreasury(1, outsider.address, cap))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");
    expect(await token.balanceOf(outsider.address)).to.equal(0n);
  });

  it("mints eligible tokens only through an authorized production module", async function () {
    const { producer, playerA, outsider, manager, token, start } = await deployFixture();
    await moveTo(start);
    await expect(token.connect(outsider).mintEligible(playerA.address, 100))
      .to.be.revertedWithCustomError(token, "OnlyMinter");
    await producer.mintEligible(await token.getAddress(), playerA.address, 100);
    expect(await token.balanceOf(playerA.address)).to.equal(100);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(100);
    expect(await token.totalSupply()).to.equal(100);
  });

  it("consumes eligible balance first on ordinary outgoing transfers", async function () {
    const { producer, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await producer.mintEligible(await token.getAddress(), playerA.address, 100);
    await token.connect(playerA).transfer(playerB.address, 40);
    expect(await token.balanceOf(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await token.balanceOf(playerB.address)).to.equal(40);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);
  });

  it("moves eligibility without minting when combat succeeds", async function () {
    const { producer, combat, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await producer.mintEligible(await token.getAddress(), playerA.address, 100);
    const supplyBefore = await token.totalSupply();
    await combat.moveEligible(await token.getAddress(), playerA.address, playerB.address, 25);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(75);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(25);
    expect(await token.balanceOf(playerA.address)).to.equal(75);
    expect(await token.balanceOf(playerB.address)).to.equal(25);
    expect(await token.totalSupply()).to.equal(supplyBefore);
  });

  it("conserves total supply and total eligibility across ordinary transfers and authorized combat moves", async function () {
    const { producer, combat, playerA, playerB, outsider, token, start } = await deployFixture();
    await moveTo(start);
    await producer.mintEligible(await token.getAddress(), playerA.address, 1000);
    const supplyBefore = await token.totalSupply();
    const eligibleBefore =
      await token.eligibleBalanceOf(playerA.address)
      + await token.eligibleBalanceOf(playerB.address)
      + await token.eligibleBalanceOf(outsider.address);

    await token.connect(playerA).transfer(playerB.address, 250);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(750);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);

    await combat.moveEligible(await token.getAddress(), playerA.address, playerB.address, 100);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(650);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(100);

    const eligibleAfter =
      await token.eligibleBalanceOf(playerA.address)
      + await token.eligibleBalanceOf(playerB.address)
      + await token.eligibleBalanceOf(outsider.address);
    expect(await token.totalSupply()).to.equal(supplyBefore);
    expect(eligibleAfter).to.equal(eligibleBefore - 250n);
    expect(await token.balanceOf(playerA.address) + await token.balanceOf(playerB.address))
      .to.equal(supplyBefore);
  });

  it("allows the full wallet balance to be transferred without changing historical ranking score", async function () {
    const { producer, playerA, playerB, token, start } = await deployFixture();
    await moveTo(start);
    await producer.mintEligible(await token.getAddress(), playerA.address, 100);

    await token.connect(playerA).transfer(playerB.address, 75);
    expect(await token.balanceOf(playerA.address)).to.equal(25);
    expect(await token.freeBalanceOf(playerA.address)).to.equal(25);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(25);
    expect(await token.balanceOf(playerB.address)).to.equal(75);
    expect(await token.rankingScoreOf(playerA.address)).to.equal(100);
    expect(await token.rankingScoreOf(playerB.address)).to.equal(0);
  });

  it("keeps ERC-20 transfers open after season end without changing historical ranking score", async function () {
    const { producer, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await producer.mintEligible(await token.getAddress(), playerA.address, 100);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await token.connect(playerA).transfer(playerB.address, 10);
    expect(await token.balanceOf(playerA.address)).to.equal(90);
    expect(await token.balanceOf(playerB.address)).to.equal(10);
    expect(await token.rankingScoreOf(playerA.address)).to.equal(100);
    expect(await token.rankingScoreOf(playerB.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(90);
  });

  it("blocks production minting and combat eligibility movement after season end", async function () {
    const { producer, combat, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await producer.mintEligible(await token.getAddress(), playerA.address, 100);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await expect(producer.mintEligible(await token.getAddress(), playerA.address, 1))
      .to.be.revertedWithCustomError(token, "SeasonNotActive");
    await expect(combat.moveEligible(await token.getAddress(), playerA.address, playerB.address, 1))
      .to.be.revertedWithCustomError(token, "SeasonNotActive");
  });

  it("creates distinct season tokens and accepts configurable whole-day durations without a 90-day cap", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const create = manager["createSeason(string,string,uint64,uint64)"];
    const day = 24 * 60 * 60;
    let startTime = now + 100;

    for (const [index, days] of [5, 10, 30, 365].entries()) {
      await create("Season " + days, "S" + days, startTime, days);
      const season = await manager.seasons(index + 1);
      expect(season.endTime - season.startTime).to.equal(BigInt(days * day));
      if (index > 0) expect(season.token).not.to.equal((await manager.seasons(index)).token);
      const phase = BigInt(days * day / 3);
      expect(await manager.phaseAt(index + 1, startTime)).to.equal(1);
      expect(await manager.phaseAt(index + 1, startTime + Number(phase))).to.equal(2);
      expect(await manager.phaseAt(index + 1, startTime + Number(phase * 2n))).to.equal(3);
      expect(await manager.phaseAt(index + 1, Number(season.endTime))).to.equal(4);
      startTime = Number(season.endTime);
    }

    await expect(create("Zero", "ZERO", startTime, 0))
      .to.be.revertedWithCustomError(manager, "InvalidSeasonDuration");
    expect(await manager.seasonCount()).to.equal(4);
  });

  it("keeps the 15-day default while deriving three equal phases", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const startTime = now + 100;
    await manager.createSeason("Default", "DEF", startTime);
    const season = await manager.seasons(1);
    const phase = 5 * 24 * 60 * 60;
    expect(season.endTime - season.startTime).to.equal(15n * 24n * 60n * 60n);
    expect(await manager.phaseAt(1, startTime + phase - 1)).to.equal(1);
    expect(await manager.phaseAt(1, startTime + phase)).to.equal(2);
    expect(await manager.phaseAt(1, startTime + phase * 2)).to.equal(3);
  });


  it("configures independent WLD prices per season until presale begins, then freezes them", async function () {
    const [owner, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const startOne = now + 10 * 86400;
    await manager["createSeason(string,string,uint64,uint64)"]("Prices 1", "P1", startOne, 20);
    await manager["createSeason(string,string,uint64,uint64)"]("Prices 2", "P2", startOne + 20 * 86400, 10);
    await expect(manager.setLandPresaleDuration(1, 11 * 86400))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");

    expect(await manager.landPriceOf(1)).to.equal(ethers.parseEther("1"));
    expect(await manager.avatarPriceOf(1)).to.equal(ethers.parseEther("2.5"));
    expect(await manager.shieldPriceOf(1)).to.equal(ethers.parseEther("0.05"));
    expect(await manager.attackBoostPriceOf(1)).to.equal(ethers.parseEther("0.05"));

    await manager.setSeasonPrices(1, ethers.parseEther("1.25"), ethers.parseEther("3"), ethers.parseEther("0.1"), ethers.parseEther("0.2"));
    await manager.setSeasonPrices(2, ethers.parseEther("2"), ethers.parseEther("4"), ethers.parseEther("0.15"), ethers.parseEther("0.25"));
    expect(await manager.landPriceOf(1)).to.equal(ethers.parseEther("1.25"));
    expect(await manager.landPriceOf(2)).to.equal(ethers.parseEther("2"));
    expect(await manager.avatarPriceOf(1)).to.equal(ethers.parseEther("3"));
    expect(await manager.avatarPriceOf(2)).to.equal(ethers.parseEther("4"));

    await expect(manager.connect(outsider).setSeasonPrices(1, 1, 1, 1, 1)).to.be.reverted;
    await ethers.provider.send("evm_setNextBlockTimestamp", [startOne - 3 * 86400]);
    await ethers.provider.send("evm_mine", []);
    await expect(manager.setSeasonPrices(1, 1, 1, 1, 1))
      .to.be.revertedWithCustomError(manager, "ConfigurationLocked");
    expect(await manager.landPriceOf(1)).to.equal(ethers.parseEther("1.25"));
  });

  it("rejects zero season prices", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("No zero", "NZ", now + 10 * 86400);
    await expect(manager.setSeasonPrices(1, 0, 1, 1, 1))
      .to.be.revertedWithCustomError(manager, "InvalidSeasonPrices");
  });

});
