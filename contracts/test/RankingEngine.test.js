const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("RankingEngine", function () {
  async function fixture(maxWinners = 3, mintParcels = true) {
    const [owner, playerA, playerB, playerC, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    await manager["createSeason(string,string,uint64,uint64,uint64)"]("Season 1", "S1", start, 15, 0);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, maxWinners);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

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
      await minter.mint(playerC.address, 4);
      await minter.mint(playerC.address, 6);
      await minter.mint(playerA.address, 5);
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

    return { owner, playerA, playerB, playerC, outsider, manager, token, ranking, production, land, minter, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  async function closeSeason(production) {
    while (!(await production.productionFinalized())) {
      await production.finalizeSeason(100);
    }
  }

  async function markProductionFinalized(production, token) {
    const productionAddress = await production.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [productionAddress]);
    await ethers.provider.send("hardhat_setBalance", [productionAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    await token.connect(await ethers.getSigner(productionAddress)).markProductionFinalized();
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [productionAddress]);
  }

  it("keeps earned points out of the ranking until the first parcel is purchased", async function () {
    const { playerA, token, ranking, land, minter, production, start } = await fixture(3, false);
    const productionAddress = await production.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [productionAddress]);
    await ethers.provider.send("hardhat_setBalance", [productionAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    const productionSigner = await ethers.getSigner(productionAddress);
    await moveTo(start);
    await token.connect(productionSigner).mintEligible(playerA.address, 75);

    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(75);
    expect(await ranking.scores(playerA.address)).to.equal(0);
    expect(await ranking.heapLength()).to.equal(0);

    await minter.mint(playerA.address, 1);
    await ranking.refreshAccount(playerA.address);
    expect(await land.purchasedLandCountOf(playerA.address)).to.equal(1);
    expect(await ranking.scores(playerA.address)).to.equal(75);
    expect(await ranking.heapLength()).to.equal(1);

    await ethers.provider.send("hardhat_stopImpersonatingAccount", [productionAddress]);
  });

  it("tracks ranking score independently from token transfers", async function () {
    const { playerA, playerB, playerC, outsider, token, ranking, production, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();
    await production.connect(playerC).claimProduction();

    expect(await ranking.scores(playerA.address)).to.equal(60);
    expect(await ranking.scores(playerB.address)).to.equal(60);
    expect(await ranking.scores(playerC.address)).to.equal(60);

    await token.connect(playerB).transfer(outsider.address, 5);
    expect(await ranking.scores(playerB.address)).to.equal(60);
    expect(await ranking.scores(outsider.address)).to.equal(0);
    expect(await ranking.scores(playerC.address)).to.equal(60);
  });

  it("keeps earned ranking points independent from token transfers during a global emergency pause and after resume", async function () {
    const { owner, playerA, playerB, outsider, manager, token, ranking, production, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();

    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await ranking.scores(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(60);
    expect(await ranking.scores(playerB.address)).to.equal(60);

    await manager.setEmergencyPause(true, ethers.id("global emergency pause"));
    expect(await manager.isModuleOperational(1, 5)).to.equal(false);

    // Model a DEX sale: the seller transfers CLY to the pool.
    await token.connect(playerA).transfer(outsider.address, 4);
    // Model a later purchase: pool inventory reaches a buyer as ordinary purchased CLY.
    await token.connect(outsider).transfer(playerB.address, 4);

    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(56);
    expect(await ranking.scores(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(outsider.address)).to.equal(0);
    expect(await ranking.scores(outsider.address)).to.equal(0);
    expect(await token.balanceOf(playerB.address)).to.equal(64);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(60);
    expect(await ranking.scores(playerB.address)).to.equal(60);

    await manager.setEmergencyPause(false, ethers.id("global emergency pause lifted"));
    expect(await manager.isModuleOperational(1, 5)).to.equal(true);

    // Resuming does not change already-earned ranking points after token transfers.
    expect(await ranking.scores(playerA.address)).to.equal(60n);
    expect(await ranking.scores(playerB.address)).to.equal(60n);
    expect(await ranking.scores(outsider.address)).to.equal(0n);
    const live = await ranking.topEntries(3);
    expect(live.accounts).to.include(playerA.address);
    expect(live.accounts).to.include(playerB.address);
    expect(live.entryScores).to.deep.equal([60n, 60n]);
  });

  it("finalizes the configured top N after the season closes", async function () {
    const { playerA, playerB, playerC, manager, token, ranking, production, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();
    await production.connect(playerC).claimProduction();
    await token.connect(playerC).transfer(playerA.address, 5);

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    const playerBScoreBeforeClosingTransfer = await token.rankingScoreOf(playerB.address);
    await token.connect(playerB).transfer(playerA.address, 1);
    expect(await token.rankingScoreOf(playerB.address)).to.equal(playerBScoreBeforeClosingTransfer);
    await closeSeason(production);
    expect(await ranking.finalized()).to.equal(false);
    await ranking.finalize();
    expect(await ranking.finalized()).to.equal(true);
    expect(await ranking.winnerCount()).to.equal(3);

    const first = await ranking.winnerAt(0);
    const second = await ranking.winnerAt(1);
    expect(first.score).to.equal(await token.rankingScoreOf(first.account));
    expect(second.score).to.equal(await token.rankingScoreOf(second.account));
    expect(first.score).to.be.greaterThanOrEqual(second.score);
    expect([playerA.address, playerB.address, playerC.address]).to.include(first.account);

    const frozenPlayerAScore = await ranking.scores(playerA.address);
    const frozenPlayerBScore = await ranking.scores(playerB.address);
    await token.connect(playerB).transfer(playerA.address, 1);
    expect(await ranking.scores(playerA.address)).to.equal(frozenPlayerAScore);
    expect(await ranking.scores(playerB.address)).to.equal(frozenPlayerBScore);
  });

  it("includes every player tied at the final paid position", async function () {
    const { playerA, playerB, playerC, manager, ranking, production, start } = await fixture(2);
    await moveTo(start + 3 * 3600);
    await production.connect(playerA).claimProduction();
    await production.connect(playerB).claimProduction();
    await production.connect(playerC).claimProduction();

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await closeSeason(production);
    await ranking.finalize();

    // Three players tie for the two paid positions. All are included so PrizeVault
    // can pool both position shares and divide by three.
    expect(await ranking.winnerCount()).to.equal(3);
    for (let i = 0; i < 3; i++) {
      const winner = await ranking.winnerAt(i);
      expect(winner.score).to.equal(7200);
    }
  });

  it("finalizes an arbitrarily large cutoff tie in bounded batches", async function () {
    const { token, ranking, manager, production, minter } = await fixture(2, false);
    const tokenAddress = await token.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [tokenAddress]);
    await ethers.provider.send("hardhat_setBalance", [tokenAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    const tokenSigner = await ethers.getSigner(tokenAddress);

    const players = [];
    for (let i = 0; i < 105; i++) {
      const digest = ethers.keccak256(ethers.toUtf8Bytes("large-cutoff-tie-" + i));
      const account = ethers.getAddress("0x" + digest.slice(-40));
      players.push(account);
      await minter.mint(account, i + 1);
      await ranking.connect(tokenSigner).updateScore(account, 50);
    }

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await markProductionFinalized(production, token);
    await ranking.finalize();
    expect(await ranking.finalized()).to.equal(false);
    expect(await ranking.winnerCount()).to.equal(100);

    await ranking.continueFinalization(100);
    expect(await ranking.finalized()).to.equal(true);
    expect(await ranking.winnerCount()).to.equal(105);
    for (let i = 0; i < 105; i++) {
      const winner = await ranking.winnerAt(i);
      expect(winner.score).to.equal(50);
    }

    await ethers.provider.send("hardhat_stopImpersonatingAccount", [tokenAddress]);
  });

  it("blocks player claims after season end and includes their pending production in the final snapshot", async function () {
    const { playerA, manager, ranking, production, token } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await expect(production.connect(playerA).claimProduction())
      .to.be.revertedWithCustomError(production, "ClaimsClosedAfterSeason");
    expect(await ranking.scores(playerA.address)).to.equal(0);

    await closeSeason(production);
    await ranking.finalize();
    expect(await token.rankingScoreOf(playerA.address)).to.be.greaterThan(0);
    expect(await ranking.scores(playerA.address)).to.equal(await token.rankingScoreOf(playerA.address));
    expect(await ranking.finalizationStarted()).to.equal(true);
  });

  it("preserves indexed max-heap invariants through many inserts, increases, decreases and removals", async function () {
    const { manager, token, ranking, production, minter, start } = await fixture(3, false);
    const tokenAddress = await token.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [tokenAddress]);
    await ethers.provider.send("hardhat_setBalance", [tokenAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    const tokenSigner = await ethers.getSigner(tokenAddress);

    const expected = new Map();
    const accounts = [];
    for (let i = 0; i < 128; i++) {
      const digest = ethers.keccak256(ethers.toUtf8Bytes("world-colonies-ranking-player-" + i));
      const account = ethers.getAddress("0x" + digest.slice(-40));
      accounts.push(account);
      await minter.mint(account, i + 1);
      const score = BigInt((i * 7919) % 997 + 1);
      expected.set(account, score);
      await ranking.connect(tokenSigner).updateScore(account, score);
    }

    // Exercise score increases, decreases, and complete removals at varied heap positions.
    for (let i = 0; i < accounts.length; i += 2) {
      const account = accounts[i];
      const score = i % 8 === 0 ? 0n : BigInt((i * 3571) % 1201 + 1);
      expected.set(account, score);
      await ranking.connect(tokenSigner).updateScore(account, score);
    }

    const heapLength = Number(await ranking.heapLength());
    const present = new Set();
    for (let i = 0; i < heapLength; i++) {
      const entry = await ranking.heapEntryAt(i);
      const account = entry.account;
      expect(entry.score).to.equal(expected.get(account));
      expect(entry.score).to.be.greaterThan(0n);
      expect(await ranking.heapIndexPlusOne(account)).to.equal(BigInt(i + 1));
      present.add(account);

      if (i > 0) {
        const parent = await ranking.heapEntryAt(Math.floor((i - 1) / 2));
        const parentWins = parent.score > entry.score
          || (parent.score === entry.score && BigInt(parent.account) < BigInt(entry.account));
        expect(parentWins).to.equal(true);
      }
    }

    for (const [account, score] of expected.entries()) {
      expect(await ranking.scores(account)).to.equal(score);
      expect(present.has(account)).to.equal(score > 0n);
      if (score === 0n) expect(await ranking.heapIndexPlusOne(account)).to.equal(0);
    }

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await markProductionFinalized(production, token);
    await ranking.finalize();
    const winners = [];
    for (let i = 0; i < Number(await ranking.winnerCount()); i++) {
      const winner = await ranking.winnerAt(i);
      winners.push({ account: winner.account, score: winner.score });
    }
    const expectedWinners = [...expected.entries()]
      .filter(([, score]) => score > 0n)
      .map(([account, score]) => ({ account, score }))
      .sort((a, b) => a.score === b.score
        ? (BigInt(a.account) < BigInt(b.account) ? -1 : 1)
        : (a.score > b.score ? -1 : 1))
      .slice(0, 3);
    if (expectedWinners.length === 3) {
      const cutoff = expectedWinners[2].score;
      const tiedBeyondCutoff = [...expected.entries()]
        .filter(([account, score]) => score === cutoff && !expectedWinners.some(w => w.account === account))
        .map(([account, score]) => ({ account, score }));
      expectedWinners.push(...tiedBeyondCutoff);
    }
    expect(winners).to.deep.equal(expectedWinners);

    await ethers.provider.send("hardhat_stopImpersonatingAccount", [tokenAddress]);
  });

  it("exposes the current live top 100 in score order without finalizing the ranking", async function () {
    const { playerA, playerB, playerC, token, ranking } = await fixture(3);
    const tokenAddress = await token.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [tokenAddress]);
    await ethers.provider.send("hardhat_setBalance", [tokenAddress, ethers.toBeHex(ethers.parseEther("1"))]);
    const tokenSigner = await ethers.getSigner(tokenAddress);

    await ranking.connect(tokenSigner).updateScore(playerA.address, 40);
    await ranking.connect(tokenSigner).updateScore(playerB.address, 90);
    await ranking.connect(tokenSigner).updateScore(playerC.address, 70);
    let live = await ranking.topEntries(3);
    expect(live.accounts).to.deep.equal([playerB.address, playerC.address, playerA.address]);
    expect(live.entryScores).to.deep.equal([90n, 70n, 40n]);
    expect(await ranking.finalized()).to.equal(false);

    await ranking.connect(tokenSigner).updateScore(playerA.address, 100);
    live = await ranking.topEntries(2);
    expect(live.accounts).to.deep.equal([playerA.address, playerB.address]);
    expect(live.entryScores).to.deep.equal([100n, 90n]);
    expect(await ranking.finalized()).to.equal(false);
    await expect(ranking.topEntries(4)).to.be.revertedWithCustomError(ranking, "InvalidWinnerCount");

    await ethers.provider.send("hardhat_stopImpersonatingAccount", [tokenAddress]);
  });

  it("supports the approved 100-position live ranking capacity", async function () {
    const { ranking, manager } = await fixture(100);
    expect(await ranking.maxWinners()).to.equal(100);
    expect(await ranking.MAX_WINNERS()).to.equal(100);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    await expect(Ranking.deploy(await manager.getAddress(), 1, 101))
      .to.be.revertedWithCustomError(ranking, "InvalidWinnerCount");
  });

  it("rejects score updates from callers other than the season token", async function () {
    const { playerA, ranking } = await fixture();
    await expect(ranking.updateScore(playerA.address, 100))
      .to.be.revertedWithCustomError(ranking, "OnlySeasonToken");
  });
});
