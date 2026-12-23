const { expect } = require("chai");
const { ethers } = require("hardhat");

const APPROVED_TOP30_BPS = [
  2000, 1500, 1000, 800, 700, 600, 500, 400, 300, 200,
  150, 150, 150, 150, 150, 150, 150, 150, 150, 150,
  50, 50, 50, 50, 50, 50, 50, 50, 50, 50
];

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
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 30);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, APPROVED_TOP30_BPS);
    await vault.setSaleAuthorization(sale.address, true);

    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSeasonClock(await manager.getAddress());
    await land.configureSeasonInventory(1, 18000, 16500, 1500);
    await land.setSale(await minter.getAddress());
    if (landCount >= 1) await minter.mint(playerA.address, 1);
    if (landCount >= 2) await minter.mint(playerB.address, 2);
    if (landCount >= 3) await minter.mint(tieThird ? playerC.address : playerB.address, 3);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1"));
    await manager.setSeasonModule(1, await production.getAddress(), true, false);
    await ranking.setProductionEngine(await production.getAddress());
    await manager.setSeasonClosureModules(1, await production.getAddress(), await ranking.getAddress(), await vault.getAddress());

    await wld.mint(sale.address, 1000);
    await wld.connect(sale).transfer(await vault.getAddress(), 1000);
    await vault.connect(sale).recordDeposit(1, 1000);

    return { owner, playerA, playerB, playerC, sale, outsider, wld, manager, ranking, vault, production, land, minter, start };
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

    expect(await vault.prizeAmount(1, playerB.address)).to.equal(200);
    expect(await vault.prizeAmount(1, playerA.address)).to.equal(150);

    await vault.connect(playerB).claimPrize(1);
    await vault.connect(playerA).claimPrize(1);
    expect(await wld.balanceOf(playerB.address)).to.equal(200);
    expect(await wld.balanceOf(playerA.address)).to.equal(150);
    expect(await vault.totalAccounted()).to.equal(650);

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

    expect(await vault.prizeAmount(1, playerA.address)).to.equal(175);
    expect(await vault.prizeAmount(1, playerB.address)).to.equal(175);
  });

  it("shares only the approved top-30 prize positions across a tie extending beyond rank 30", async function () {
    const { owner, manager, ranking, vault, production, minter, wld } = await fixture(0);
    const tiedWallets = Array.from({ length: 31 }, () => ethers.Wallet.createRandom());
    for (let i = 0; i < tiedWallets.length; i++) {
      await minter.mint(tiedWallets[i].address, i + 1);
    }

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await production.finalizeProduction(Array.from({ length: 31 }, (_, i) => i + 1));
    await vault.finalizeSeason(1);

    expect(await ranking.winnerCount()).to.equal(30);
    expect(await ranking.cutoffTieCount()).to.equal(31);
    expect(await vault.cutoffTiePrizePerWinner(1)).to.equal(32);
    for (const wallet of tiedWallets) {
      expect(await ranking.isCutoffTieMember(wallet.address)).to.equal(true);
    }

    const topPreview = new Set();
    for (let rank = 0; rank < 30; rank++) {
      topPreview.add((await ranking.winnerAt(rank)).account.toLowerCase());
    }
    const beyondTop30 = tiedWallets.find(wallet => !topPreview.has(wallet.address.toLowerCase()));
    expect(beyondTop30).to.not.equal(undefined);
    await owner.sendTransaction({ to: beyondTop30.address, value: ethers.parseEther("1") });
    await vault.connect(beyondTop30.connect(ethers.provider)).claimPrize(1);
    expect(await wld.balanceOf(beyondTop30.address)).to.equal(32);
    expect(await vault.totalAccounted()).to.equal(968);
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

  it("enforces the immutable approved top-30 schedule and a 30-winner ranking engine", async function () {
    const [owner] = await ethers.getSigners();
    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Fixed Top 30", "TOP30", now + 4 * 24 * 60 * 60);
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());

    const alteredSchedule = [...APPROVED_TOP30_BPS];
    alteredSchedule[0] = 1999;
    await expect(vault.setPrizeSchedule(1, alteredSchedule))
      .to.be.revertedWithCustomError(vault, "InvalidSchedule");
    await expect(vault.setPrizeSchedule(1, APPROVED_TOP30_BPS.slice(0, 20)))
      .to.be.revertedWithCustomError(vault, "InvalidSchedule");

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking20 = await Ranking.deploy(await manager.getAddress(), 1, 20);
    await expect(vault.setRankingEngine(1, await ranking20.getAddress()))
      .to.be.revertedWithCustomError(vault, "InvalidSchedule");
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

    expect(await vault.prizeAmount(1, playerA.address)).to.equal(200);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(1000);
    await vault.connect(playerA).claimPrize(1);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(800);
    expect(await vault.totalAccounted()).to.equal(800);
  });
});
