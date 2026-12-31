const { expect } = require("chai");
const { ethers } = require("hardhat");

const APPROVED_PRIZE_SCHEDULE_BPS = [1500, 1000, 700, 500, 400, 350, 300, 250, 200, 150, ...Array(20).fill(100), ...Array(20).fill(50), ...Array(50).fill(33)];

describe("PrizeVault", function () {
  async function fixture(maxWinners = 100, mintParcels = true) {
    const [owner, playerA, playerB, sale, outsider] = await ethers.getSigners();

    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    await manager.createSeason("Season 1", "S1", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, maxWinners);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, APPROVED_PRIZE_SCHEDULE_BPS);
    await vault.setSaleAuthorization(sale.address, true);

    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await manager.setSeasonLandNFT(1, await land.getAddress());
    if (mintParcels) {
      await minter.mint(playerA.address, 1);
      await minter.mint(playerB.address, 2);
      await minter.mint(playerB.address, 3);
      await minter.mint(playerA.address, 4);
    }

    const Progression = await ethers.getContractFactory("LandProgression");
    const progression = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), await token.getAddress(), 1, owner.address, ethers.ZeroAddress
    );
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);
    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, 10);
    await production.setLandProgression(await progression.getAddress());
    await progression.setProductionEngine(await production.getAddress());
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    await wld.mint(sale.address, 1000);
    await wld.connect(sale).transfer(await vault.getAddress(), 1000);
    await vault.connect(sale).recordDeposit(1, 1000);

    return { owner, playerA, playerB, sale, outsider, wld, manager, ranking, vault, land, minter, production, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  async function closeProduction(production) {
    while (!(await production.productionFinalized())) {
      await production.finalizeSeason(100);
    }
  }

  async function markProductionFinalized(production, manager) {
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);
    const productionAddress = await production.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [productionAddress]);
    await ethers.provider.send("hardhat_setBalance", [productionAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    await token.connect(await ethers.getSigner(productionAddress)).markProductionFinalized();
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [productionAddress]);
  }

  it("fails closed when manager ownership changes before vault ownership", async function () {
    const { owner, outsider, manager, vault, sale } = await fixture(100, false);
    await manager.transferOwnership(outsider.address);
    await expect(vault.connect(owner).setSaleAuthorization(sale.address, false))
      .to.be.revertedWithCustomError(vault, "AdminOwnerMismatch");
    await vault.transferOwnership(outsider.address);
    await vault.connect(outsider).setSaleAuthorization(sale.address, false);
    expect(await vault.authorizedSales(sale.address)).to.equal(false);
  });

  it("pays only the finalized ranking and allows each winner to claim once", async function () {
    const { playerA, playerB, manager, wld, vault, production, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await closeProduction(production);
    await vault.finalizeSeason(1);

    expect(await vault.prizeAmount(1, playerB.address)).to.equal(175);
    expect(await vault.prizeAmount(1, playerA.address)).to.equal(175);

    await vault.connect(playerB).claimPrize(1);
    await vault.connect(playerA).claimPrize(1);
    expect(await wld.balanceOf(playerB.address)).to.equal(175);
    expect(await wld.balanceOf(playerA.address)).to.equal(175);
    expect(await vault.totalAccounted()).to.equal(650);

    await expect(vault.connect(playerB).claimPrize(1))
      .to.be.revertedWithCustomError(vault, "AlreadyClaimed");
  });

  it("allows the owner to manually deliver only an already allocated prize once", async function () {
    const { owner, playerA, playerB, outsider, manager, wld, vault, production, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await closeProduction(production);
    await vault.finalizeSeason(1);

    await expect(vault.connect(owner).claimPrizeFor(1, playerA.address))
      .to.emit(vault, "AdminPrizeClaimed")
      .withArgs(1, owner.address, playerA.address, 175);
    expect(await wld.balanceOf(playerA.address)).to.equal(175);
    expect(await vault.prizeClaimed(1, playerA.address)).to.equal(true);
    expect(await vault.totalAccounted()).to.equal(825);

    await expect(vault.connect(playerA).claimPrize(1))
      .to.be.revertedWithCustomError(vault, "AlreadyClaimed");
    await expect(vault.connect(owner).claimPrizeFor(1, playerA.address))
      .to.be.revertedWithCustomError(vault, "AlreadyClaimed");
    await expect(vault.connect(owner).claimPrizeFor(1, outsider.address))
      .to.be.revertedWithCustomError(vault, "NoPrize");
    await expect(vault.connect(owner).claimPrizeFor(1, ethers.ZeroAddress))
      .to.be.revertedWithCustomError(vault, "ZeroAddress");
    await expect(vault.connect(playerB).claimPrizeFor(1, playerB.address))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
  });

  it("splits the combined first and second place prizes equally on a tie", async function () {
    const { playerA, playerB, manager, vault, production, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await closeProduction(production);
    await vault.finalizeSeason(1);

    // Both players finish with the same aggregate production and split the first two shares.
    expect(await vault.prizeAmount(1, playerA.address)).to.equal(175);
    expect(await vault.prizeAmount(1, playerB.address)).to.equal(175);
  });

  it("finalizes and allocates an arbitrarily large cutoff tie across bounded calls", async function () {
    const { playerA, ranking, manager, vault, wld, production, minter } = await fixture(30, false);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);
    const tokenAddress = await token.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [tokenAddress]);
    await ethers.provider.send("hardhat_setBalance", [tokenAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    const tokenSigner = await ethers.getSigner(tokenAddress);
    const players = [];

    for (let i = 0; i < 205; i++) {
      const digest = ethers.keccak256(ethers.toUtf8Bytes("prize-cutoff-tie-" + i));
      const account = ethers.getAddress("0x" + digest.slice(-40));
      players.push(account);
      await minter.mint(account, i + 1);
      await ranking.connect(tokenSigner).updateScore(account, 100);
    }

    await moveTo(Number(season.endTime));
    await markProductionFinalized(production, manager);
    await vault.finalizeSeason(1);
    expect(await ranking.finalized()).to.equal(false);
    expect(await vault.seasonFinalized(1)).to.equal(false);
    await expect(vault.connect(playerA).claimPrize(1))
      .to.be.revertedWithCustomError(vault, "SeasonNotEnded");

    for (let i = 0; i < 10 && !(await vault.seasonFinalized(1)); i++) {
      await vault.finalizeSeason(1);
    }

    expect(await ranking.finalized()).to.equal(true);
    expect(await ranking.winnerCount()).to.equal(205);
    expect(await vault.seasonFinalized(1)).to.equal(true);
    let allocated = 0n;
    const payouts = [];
    for (const account of players) {
      const amount = await vault.prizeAmount(1, account);
      expect(amount).to.equal(4n);
      payouts.push(amount);
      allocated += amount;
    }
    expect(payouts.every(amount => amount === 4n)).to.equal(true);
    expect(allocated).to.equal(820);
    expect(await vault.totalAccounted()).to.equal(1000);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(1000);

    await ethers.provider.send("hardhat_stopImpersonatingAccount", [tokenAddress]);
  });

  it("normalizes occupied prize weights proportionally across actual winners", async function () {
    const { playerA, sale, ranking, manager, vault, wld, production, minter } = await fixture(30, false);
    await wld.mint(sale.address, 99000);
    await wld.connect(sale).transfer(await vault.getAddress(), 99000);
    await vault.connect(sale).recordDeposit(1, 99000);

    const season = await manager.seasons(1);
    const tokenAddress = season.token;
    await ethers.provider.send("hardhat_impersonateAccount", [tokenAddress]);
    await ethers.provider.send("hardhat_setBalance", [tokenAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    const tokenSigner = await ethers.getSigner(tokenAddress);
    const players = [];
    for (let i = 0; i < 20; i++) {
      const digest = ethers.keccak256(ethers.toUtf8Bytes("twenty-prize-player-" + i));
      const account = ethers.getAddress("0x" + digest.slice(-40));
      players.push(account);
      await minter.mint(account, i + 1);
      await ranking.connect(tokenSigner).updateScore(account, 1000 - i);
    }

    await moveTo(Number(season.endTime));
    await markProductionFinalized(production, manager);
    await vault.finalizeSeason(1);

    const shares = APPROVED_PRIZE_SCHEDULE_BPS.slice(0, players.length);
    const totalWeight = shares.reduce((sum, share) => sum + BigInt(share), 0n);
    let cumulativeWeight = 0n;
    let allocated = 0n;
    for (let i = 0; i < players.length; i++) {
      const before = (100000n * cumulativeWeight) / totalWeight;
      cumulativeWeight += BigInt(shares[i]);
      const after = (100000n * cumulativeWeight) / totalWeight;
      const expectedBase = after - before;
      const amount = await vault.prizeAmount(1, players[i]);
      expect(amount).to.equal(expectedBase);
      allocated += amount;
    }
    expect(allocated).to.equal(100000n);
    expect(await vault.seasonFinalized(1)).to.equal(true);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(100000n);

    await ethers.provider.send("hardhat_stopImpersonatingAccount", [tokenAddress]);
  });

  it("rejects a ranking engine bound to a different season manager", async function () {
    const { owner, wld, manager } = await fixture();
    const WrongManager = await ethers.getContractFactory("SeasonManager");
    const wrongManager = await WrongManager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await wrongManager.createSeason("Different Season 1", "DS1", now + 200);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const wrongRanking = await Ranking.deploy(await wrongManager.getAddress(), 1, 100);

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await expect(vault.setRankingEngine(1, await wrongRanking.getAddress()))
      .to.be.revertedWithCustomError(vault, "InvalidRankingEngine");
  });

  it("rejects a RankingEngine configured with fewer than the approved 100 positions", async function () {
    const { owner, wld, manager } = await fixture();
    const Ranking = await ethers.getContractFactory("RankingEngine");
    const shortRanking = await Ranking.deploy(await manager.getAddress(), 1, 99);
    const Vault = await ethers.getContractFactory("PrizeVault");
    const freshVault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await expect(freshVault.setRankingEngine(1, await shortRanking.getAddress()))
      .to.be.revertedWithCustomError(freshVault, "InvalidRankingEngine");
  });

  it("accepts a 100-entry schedule and exposes the configured position count", async function () {
    const { owner, wld, manager, ranking } = await fixture();
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, APPROVED_PRIZE_SCHEDULE_BPS);
    expect(await vault.MAX_POSITIONS()).to.equal(100);
    expect(await vault.prizeScheduleLength(1)).to.equal(100);
  });

  it("rejects a non-approved schedule even when its percentages sum to 100%", async function () {
    const { owner, wld, manager, ranking } = await fixture();
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());

    await expect(vault.setPrizeSchedule(1, [10000]))
      .to.be.revertedWithCustomError(vault, "InvalidSchedule");

    const altered = [...APPROVED_PRIZE_SCHEDULE_BPS];
    altered[0] -= 1;
    altered[1] += 1;
    await expect(vault.setPrizeSchedule(1, altered))
      .to.be.revertedWithCustomError(vault, "InvalidSchedule");
  });

  it("rejects deposits from unauthorized accounts", async function () {
    const { vault, outsider } = await fixture();
    await expect(vault.connect(outsider).recordDeposit(1, 1))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedSale");
  });

  it("does not allow a sale to account the same WLD balance twice", async function () {
    const { sale, vault } = await fixture();
    await expect(vault.connect(sale).recordDeposit(1, 1))
      .to.be.revertedWithCustomError(vault, "InsufficientUnaccountedBalance");
    expect(await vault.prizePool(1)).to.equal(1000);
    expect(await vault.totalAccounted()).to.equal(1000);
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

  it("keeps vacant shares reserved and assigns them to administration after 30 days", async function () {
    const { owner, playerA, manager, wld, vault, minter, production, start } = await fixture(30, false);
    await minter.mint(playerA.address, 1);
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await closeProduction(production);
    await vault.finalizeSeason(1);

    expect(await vault.prizeAmount(1, playerA.address)).to.equal(200);
    await vault.connect(playerA).claimPrize(1);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(800);
    expect(await vault.totalAccounted()).to.equal(800);
    await moveTo(Number(season.endTime) + 30 * 24 * 60 * 60 + 1);
    await vault.sweepExpiredPrizes(1);
    expect(await wld.balanceOf(owner.address)).to.equal(800);
    expect(await vault.totalAccounted()).to.equal(0);
    expect(await vault.expiredPrizesSwept(1)).to.equal(true);
  });
});
