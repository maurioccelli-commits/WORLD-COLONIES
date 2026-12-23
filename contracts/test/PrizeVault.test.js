const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("PrizeVault", function () {
  async function fixture(landCount = 3, tieThird = false) {
    const [owner, playerA, playerB, sale, outsider, playerC] = await ethers.getSigners();

    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 4 * 24 * 60 * 60;
    await manager.createSeason("Season 1", "S1", start);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 2);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, [7000, 3000]);
    const Closure = await ethers.getContractFactory("MockSeasonClosure");
    const closure = await Closure.deploy();
    await manager.setSeasonClosureModules(1, await closure.getAddress(), await closure.getAddress(), await vault.getAddress());
    await vault.setSaleAuthorization(sale.address, true);

    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(playerA.address, 1);
    if (landCount >= 2) await minter.mint(playerB.address, 2);
    if (landCount >= 3) await minter.mint(tieThird ? playerC.address : playerB.address, 3);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1"));
    await manager.setSeasonModule(1, await production.getAddress(), true, false);
    await ranking.setProductionEngine(await production.getAddress());

    await wld.mint(sale.address, 1000);
    await wld.connect(sale).transfer(await vault.getAddress(), 1000);
    await vault.connect(sale).recordDeposit(1, 1000);

    return { owner, playerA, playerB, playerC, sale, outsider, wld, manager, ranking, vault, production, closure, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("pays only the finalized ranking and allows each winner to claim once", async function () {
    const { playerA, playerB, manager, wld, vault, production, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2, 3]);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction([1, 2, 3]);
    await vault.finalizeSeason(1);

    expect(await vault.prizeAmount(1, playerB.address)).to.equal(700);
    expect(await vault.prizeAmount(1, playerA.address)).to.equal(300);

    await vault.connect(playerB).claimPrize(1);
    await vault.connect(playerA).claimPrize(1);
    expect(await wld.balanceOf(playerB.address)).to.equal(700);
    expect(await wld.balanceOf(playerA.address)).to.equal(300);
    expect(await vault.totalAccounted()).to.equal(0);

    await expect(vault.connect(playerB).claimPrize(1))
      .to.be.revertedWithCustomError(vault, "AlreadyClaimed");
  });

  it("finalizes production, ranking and prizes during a post-season pause while the 30-day claim clock keeps running", async function () {
    const { playerB, manager, vault, production, start, wld } = await fixture();
    const season = await manager.seasons(1);
    const realEnd = Number(season.endTime);
    await moveTo(realEnd + 24 * 3600);
    await manager.pauseGame("post-season maintenance");
    expect(await manager.realSeasonEndTimestamp(1)).to.equal(season.endTime);

    const pausedBlock = await ethers.provider.getBlock("latest");
    await moveTo(pausedBlock.timestamp + 5 * 24 * 3600);
    await production.finalizeProduction([1, 2, 3]);
    await vault.finalizeSeason(1);
    await manager.verifySeasonClose(1);

    expect(await manager.gamePaused()).to.equal(true);
    expect(await manager.seasonCloseVerified(1)).to.equal(true);
    expect(await vault.claimDeadline(1)).to.equal(realEnd + 30 * 24 * 3600);
    await vault.connect(playerB).claimPrize(1);
    expect(await wld.balanceOf(playerB.address)).to.be.greaterThan(0);
  });

  it("averages prize positions among tied players", async function () {
    const { playerA, playerB, manager, vault, production, start } = await fixture(2);
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction([1, 2]);
    await vault.finalizeSeason(1);

    expect(await vault.prizeAmount(1, playerA.address)).to.equal(500);
    expect(await vault.prizeAmount(1, playerB.address)).to.equal(500);
  });

  it("shares the cutoff positions with every tied wallet, including wallets beyond the top-N preview", async function () {
    const { playerA, playerB, playerC, manager, ranking, vault, production, start, wld } = await fixture(3, true);
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);
    await production.connect(playerC).claimProduction([3]);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction([1, 2, 3]);
    await vault.finalizeSeason(1);

    expect(await ranking.winnerCount()).to.equal(2);
    expect(await ranking.cutoffTieCount()).to.equal(3);
    expect(await vault.cutoffTiePrizePerWinner(1)).to.equal(333);
    expect(await vault.prizeAmount(1, playerC.address)).to.equal(0);

    await vault.connect(playerA).claimPrize(1);
    await vault.connect(playerB).claimPrize(1);
    await vault.connect(playerC).claimPrize(1);
    expect(await wld.balanceOf(playerA.address)).to.equal(333);
    expect(await wld.balanceOf(playerB.address)).to.equal(333);
    expect(await wld.balanceOf(playerC.address)).to.equal(333);
    expect(await vault.totalAccounted()).to.equal(1);
  });

  it("closes claims after 30 days and lets the owner sweep only the remaining prize funds", async function () {
    const { owner, playerA, manager, vault, production, wld, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction([1, 2, 3]);
    await vault.finalizeSeason(1);

    const deadline = await vault.claimDeadline(1);
    await moveTo(Number(deadline) + 1);
    await expect(vault.connect(playerA).claimPrize(1))
      .to.be.revertedWithCustomError(vault, "ClaimPeriodExpired");

    await vault.sweepExpiredPrizes(1, owner.address);
    expect(await wld.balanceOf(owner.address)).to.equal(1000);
    expect(await vault.totalAccounted()).to.equal(0);
    await expect(vault.sweepExpiredPrizes(1, owner.address))
      .to.be.revertedWithCustomError(vault, "ExpiredPrizesAlreadySwept");
  });

  it("rejects deposits from unauthorized accounts", async function () {
    const { vault, outsider } = await fixture();
    await expect(vault.connect(outsider).recordDeposit(1, 1))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedSale");
  });

  it("rejects deposits after the season closes", async function () {
    const { sale, manager, wld, vault } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await wld.mint(sale.address, 10);
    await wld.connect(sale).transfer(await vault.getAddress(), 10);
    await expect(vault.connect(sale).recordDeposit(1, 10))
      .to.be.revertedWithCustomError(vault, "SeasonAlreadyEnded");
  });

  it("keeps the unallocated pool in the vault when fewer winners exist than paid positions", async function () {
    const { playerA, manager, wld, vault, production, start } = await fixture(1);
    await moveTo(start + 3600);
    await production.connect(playerA).claimProduction([1]);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction([1]);
    await vault.finalizeSeason(1);

    expect(await vault.prizeAmount(1, playerA.address)).to.equal(700);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(1000);
    await vault.connect(playerA).claimPrize(1);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(300);
    expect(await vault.totalAccounted()).to.equal(300);
  });
});
