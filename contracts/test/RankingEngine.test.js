const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("RankingEngine", function () {
  async function fixture() {
    const [owner, playerA, playerB, playerC, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 4 * 24 * 60 * 60;
    await manager.createSeason("Season 1", "S1", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 3);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    await land.setSeasonClock(await manager.getAddress());
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(playerA.address, 1);
    await minter.mint(playerB.address, 2);
    await minter.mint(playerB.address, 3);
    await minter.mint(playerC.address, 4);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1"));
    await manager.setSeasonModule(1, await production.getAddress(), true, false);
    await ranking.setProductionEngine(await production.getAddress());

    return { owner, playerA, playerB, playerC, outsider, manager, token, ranking, production, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("tracks eligible balances and ignores tokens received by ordinary transfer", async function () {
    const { playerA, playerB, playerC, outsider, token, ranking, production, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2, 3]);
    await production.connect(playerC).claimProduction([4]);

    expect(await ranking.scores(playerA.address)).to.be.closeTo(ethers.parseEther("1"), ethers.parseEther("0.01"));
    expect(await ranking.scores(playerB.address)).to.be.closeTo(ethers.parseEther("2"), ethers.parseEther("0.01"));
    expect(await ranking.scores(playerC.address)).to.be.closeTo(ethers.parseEther("1"), ethers.parseEther("0.01"));

    await token.connect(playerB).transfer(outsider.address, ethers.parseEther("0.5"));
    expect(await ranking.scores(playerB.address)).to.be.closeTo(ethers.parseEther("1.5"), ethers.parseEther("0.01"));
    expect(await ranking.scores(outsider.address)).to.equal(0);
    expect(await ranking.scores(playerC.address)).to.be.closeTo(ethers.parseEther("1"), ethers.parseEther("0.01"));
  });

  it("finalizes the configured top N after the season closes", async function () {
    const { playerA, playerB, playerC, manager, token, ranking, production, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2, 3]);
    await production.connect(playerC).claimProduction([4]);
    await token.connect(playerC).transfer(playerA.address, ethers.parseEther("0.5"));

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction([1, 2, 3, 4]);
    await expect(ranking.finalize()).to.emit(ranking, "RankingFinalized");
    expect(await ranking.finalized()).to.equal(true);
    expect(await ranking.winnerCount()).to.equal(3);

    const first = await ranking.winnerAt(0);
    const second = await ranking.winnerAt(1);
    expect(first.account).to.equal(playerB.address);
    expect(first.score).to.be.closeTo(ethers.parseEther("720"), ethers.parseEther("0.01"));
    expect(second.account).to.equal(playerA.address);
    expect(second.score).to.be.closeTo(ethers.parseEther("360"), ethers.parseEther("0.01"));
  });

  it("freezes the ranking at season end despite transfers before delayed production settlement", async function () {
    const { playerA, outsider, manager, token, ranking, production } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.startTime) + 3600);
    await production.connect(playerA).claimProduction([1]);

    await moveTo(Number(season.endTime));
    const balanceAtClose = await token.eligibleBalanceAtTime(playerA.address, season.endTime);
    await token.connect(playerA).transfer(outsider.address, ethers.parseEther("0.5"));
    expect(await ranking.scores(playerA.address)).to.equal(balanceAtClose);

    await production.finalizeProduction([1, 2, 3, 4]);
    const pendingAdded = await token.finalizedProductionAdded(playerA.address);
    await ranking.finalize();

    expect(await ranking.scores(playerA.address)).to.equal(balanceAtClose + pendingAdded);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(balanceAtClose - ethers.parseEther("0.5") + pendingAdded);
    expect(await ranking.scores(playerA.address)).to.be.greaterThan(await token.eligibleBalanceOf(playerA.address));
  });

  it("includes every parcel's pending production in the final ranking", async function () {
    const { playerA, manager, ranking, production, token, start } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime) + 1);
    await expect(production.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(production, "SeasonNotActive");
    await production.finalizeProduction([1, 2, 3, 4]);
    expect(await token.eligibleBalanceOf(playerA.address)).to.be.greaterThan(0);
    expect(await ranking.scores(playerA.address)).to.equal(await token.eligibleBalanceOf(playerA.address));
  });

  it("refuses to finalize ranking until all minted parcels are settled", async function () {
    const { manager, ranking, production } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await expect(ranking.finalize()).to.be.revertedWithCustomError(ranking, "ProductionNotFinalized");
    await production.finalizeProduction([1, 2]);
    await expect(ranking.finalize()).to.be.revertedWithCustomError(ranking, "ProductionNotFinalized");
    await production.finalizeProduction([3, 4]);
    await ranking.finalize();
    expect(await ranking.finalized()).to.equal(true);
  });

  it("rejects score updates from callers other than the season token", async function () {
    const { playerA, ranking } = await fixture();
    await expect(ranking.updateScore(playerA.address, 100))
      .to.be.revertedWithCustomError(ranking, "OnlySeasonToken");
  });
});
