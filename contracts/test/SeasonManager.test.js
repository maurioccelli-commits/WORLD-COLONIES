const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonManager and SeasonToken", function () {
  async function deployFixture() {
    const [owner, producer, combat, playerA, playerB, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 4 * 24 * 60 * 60;
    const tx = await manager.createSeason("World Colonies Season 1", "WCS1", start);
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => {
      try { return manager.interface.parseLog(log); } catch { return null; }
    }).find(parsed => parsed && parsed.name === "SeasonCreated");
    const token = await ethers.getContractAt("SeasonToken", event.args.token);
    const Closure = await ethers.getContractFactory("MockSeasonClosure");
    const closure = await Closure.deploy();
    await manager.setSeasonClosureModules(1, await closure.getAddress(), await closure.getAddress(), await closure.getAddress());
    await manager.setSeasonModule(1, producer.address, true, false);
    await manager.setSeasonModule(1, combat.address, false, true);
    return { owner, producer, combat, playerA, playerB, outsider, manager, token, closure, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("freezes ranking eligibility at season end while allowing final production settlement", async function () {
    const { owner, producer, playerA, playerB, manager, token, closure, start } = await deployFixture();
    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 30);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());
    await ranking.setProductionEngine(await closure.getAddress());

    await moveTo(start + 3600);
    await token.connect(producer).mintEligible(playerA.address, ethers.parseEther("100"));
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(ethers.parseEther("100"));

    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await token.connect(playerA).transfer(playerB.address, ethers.parseEther("50"));
    expect(await token.balanceOf(playerA.address)).to.equal(ethers.parseEther("50"));
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(ethers.parseEther("100"));
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);

    await token.connect(producer).mintEligibleForProduction(playerA.address, ethers.parseEther("25"));
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(ethers.parseEther("125"));
    await ranking.finalize();
    const [winner, score] = await ranking.winnerAt(0);
    expect(winner).to.equal(playerA.address);
    expect(score).to.equal(ethers.parseEther("125"));
    expect(await ranking.winnerCount()).to.equal(1);
  });

  it("creates a unique token and fixes a 15-day season after a 3-day presale", async function () {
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
      .to.be.revertedWithCustomError(manager, "PreviousSeasonNotClosed");
    const latest = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(manager.createSeason("Now", "NOW", latest))
      .to.be.revertedWithCustomError(manager, "InvalidStartTime");
    const past = latest - 1;
    await expect(manager.createSeason("Past", "PST", past))
      .to.be.revertedWithCustomError(manager, "InvalidStartTime");
  });

  it("opens sales in presale and Preparation, then requires verified close before the next presale", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const Closure = await ethers.getContractFactory("MockSeasonClosure");
    const closure = await Closure.deploy();
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 4 * 24 * 60 * 60);
    const first = await manager.seasons(1);
    await manager.setSeasonClosureModules(1, await closure.getAddress(), await closure.getAddress(), await closure.getAddress());

    expect(await manager.nextSeasonForSale()).to.equal(0);
    await moveTo(Number(first.startTime) - 3 * 24 * 60 * 60);
    expect(await manager.nextSeasonForSale()).to.equal(1);
    await moveTo(Number(first.startTime));
    expect(await manager.nextSeasonForSale()).to.equal(1);
    await moveTo(Number(first.endTime));
    expect(await manager.nextSeasonForSale()).to.equal(0);
    await expect(manager.createSeason("Season 2", "S2", first.endTime + 6n * 24n * 60n * 60n))
      .to.be.revertedWithCustomError(manager, "PreviousSeasonNotClosed");

    await manager.verifySeasonClose(1);
    const nextStart = (await manager.gameTimestamp()) + 6n * 24n * 60n * 60n + 3600n;
    await manager.createSeason("Season 2", "S2", nextStart);
    const second = await manager.seasons(2);
    await manager.setSeasonClosureModules(2, await closure.getAddress(), await closure.getAddress(), await closure.getAddress());
    await moveTo(Number(second.startTime) - 3 * 24 * 60 * 60);
    expect(await manager.nextSeasonForSale()).to.equal(2);
    await moveTo(Number(second.startTime));
    expect(await manager.nextSeasonForSale()).to.equal(2);
  });

  it("moves through scheduled, presale, preparation, conflict, total war and ended phases", async function () {
    const { manager, start } = await deployFixture();
    expect(await manager.seasonState(1)).to.equal(1);
    await moveTo(start - 3 * 24 * 60 * 60);
    expect(await manager.seasonState(1)).to.equal(2);
    expect(await manager.nextSeasonForSale()).to.equal(1);
    await moveTo(start);
    expect(await manager.seasonState(1)).to.equal(3);
    expect(await manager.isSeasonActive(1)).to.equal(true);
    expect(await manager.isCombatActive(1)).to.equal(false);
    expect(await manager.isClaimActive(1)).to.equal(true);
    expect(await manager.nextSeasonForSale()).to.equal(1);
    await moveTo(start + 5 * 24 * 60 * 60);
    expect(await manager.seasonState(1)).to.equal(4);
    expect(await manager.isCombatActive(1)).to.equal(true);
    expect(await manager.nextSeasonForSale()).to.equal(0);
    expect(await manager.isClaimActive(1)).to.equal(true);
    await moveTo(start + 10 * 24 * 60 * 60);
    expect(await manager.seasonState(1)).to.equal(5);
    expect(await manager.isCombatActive(1)).to.equal(true);
    expect(await manager.isClaimActive(1)).to.equal(false);
    await moveTo(start + 15 * 24 * 60 * 60);
    expect(await manager.seasonState(1)).to.equal(6);
    expect(await manager.isSeasonActive(1)).to.equal(false);
  });

  it("freezes every season phase on a global emergency pause and resumes the same game time", async function () {
    const { owner, manager, start } = await deployFixture();
    await moveTo(start + 6 * 24 * 60 * 60);
    expect(await manager.isCombatActive(1)).to.equal(true);

    await expect(manager.connect(owner).pauseGame("security incident"))
      .to.emit(manager, "GamePaused");
    const frozenGameTime = await manager.gameTimestamp();
    const pausedBlock = await ethers.provider.getBlock("latest");
    expect(await manager.gamePaused()).to.equal(true);
    expect(await manager.seasonState(1)).to.equal(7);
    expect(await manager.isCombatActive(1)).to.equal(false);
    expect(await manager.nextSeasonForSale()).to.equal(0);

    await moveTo(pausedBlock.timestamp + 4 * 60 * 60);
    expect(await manager.gameTimestamp()).to.equal(frozenGameTime);
    await expect(manager.pauseGame("duplicate")).to.be.revertedWithCustomError(manager, "GameAlreadyPaused");

    await expect(manager.resumeGame("review completed")).to.emit(manager, "GameResumed");
    expect(await manager.gameTimestamp()).to.equal(frozenGameTime);
    expect(await manager.gamePaused()).to.equal(false);
    expect(await manager.isCombatActive(1)).to.equal(true);
  });

  it("requires a reason for emergency pause and resume", async function () {
    const { manager } = await deployFixture();
    await expect(manager.pauseGame("")).to.be.revertedWithCustomError(manager, "EmptyPauseReason");
    await expect(manager.resumeGame("not paused")).to.be.revertedWithCustomError(manager, "GameNotPaused");
  });

  it("mints eligible tokens only through an authorized production module", async function () {
    const { producer, playerA, outsider, manager, token, start } = await deployFixture();
    await moveTo(start);
    await expect(token.connect(outsider).mintEligible(playerA.address, 100))
      .to.be.revertedWithCustomError(token, "OnlyMinter");
    await token.connect(producer).mintEligible(playerA.address, 100);
    expect(await token.balanceOf(playerA.address)).to.equal(100);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(100);
    expect(await token.totalSupply()).to.equal(100);
  });

  it("blocks token transfers during the global pause without changing eligibility", async function () {
    const { producer, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    await manager.pauseGame("emergency");
    const pausedBlock = await ethers.provider.getBlock("latest");
    const frozenTime = await manager.gameTimestamp();

    await expect(token.connect(playerA).transfer(playerB.address, 10))
      .to.be.revertedWithCustomError(token, "GamePaused");
    await moveTo(pausedBlock.timestamp + 3 * 60 * 60);
    expect(await manager.gameTimestamp()).to.equal(frozenTime);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(100);

    await manager.resumeGame("resolved");
    await token.connect(playerA).transfer(playerB.address, 10);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(90);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);
  });

  it("consumes eligible balance first on ordinary outgoing transfers", async function () {
    const { producer, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    await token.connect(playerA).transfer(playerB.address, 40);
    expect(await token.balanceOf(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await token.balanceOf(playerB.address)).to.equal(40);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);
  });

  it("locks force neutrally without changing token balances, eligibility or supply", async function () {
    const { producer, combat, playerA, playerB, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    const supplyBefore = await token.totalSupply();

    await token.connect(combat).lockBalance(playerA.address, 25);
    expect(await token.balanceOf(playerA.address)).to.equal(100);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(100);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(25);
    expect(await token.totalSupply()).to.equal(supplyBefore);
    await expect(token.connect(playerA).transfer(playerB.address, 76))
      .to.be.revertedWithCustomError(token, "LockedTokens");

    await token.connect(combat).unlockBalance(playerA.address, 0, 25);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(100);
  });

  it("locks non-eligible market tokens before eligible production tokens", async function () {
    const { producer, combat, playerA, playerB, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    await token.connect(playerA).transfer(playerB.address, 40);

    await token.connect(combat).lockBalance(playerB.address, 25);
    expect(await token.lockedNonEligibleOf(playerB.address)).to.equal(25);
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(0);

    await token.connect(combat).lockBalance(playerA.address, 60);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);

    await token.connect(combat).unlockBalance(playerA.address, 0, 60);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
  });

  it("burns upgrade payments, removes eligible score and protects locked tokens", async function () {
    const { manager, producer, combat, outsider, playerA, token, start } = await deployFixture();
    await manager.setSeasonBurner(1, outsider.address, true);
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    await token.connect(combat).lockBalance(playerA.address, 60);

    await expect(token.connect(outsider).burnForUpgrade(playerA.address, 41))
      .to.be.revertedWithCustomError(token, "InsufficientUnlockedEligibleBalance");
    await token.connect(outsider).burnForUpgrade(playerA.address, 40);

    expect(await token.totalSupply()).to.equal(60);
    expect(await token.balanceOf(playerA.address)).to.equal(60);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(60);
  });

  it("keeps the end-time historical balance stable after later transfers", async function () {
    const { producer, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime) - 2);
    await token.connect(playerA).transfer(playerB.address, 10);
    await moveTo(Number(season.endTime));
    await token.connect(playerA).transfer(playerB.address, 10);
    expect(await token.eligibleBalanceAtTime(playerA.address, season.endTime)).to.equal(90);
    expect(await token.eligibleBalanceAtTime(playerB.address, season.endTime)).to.equal(0);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(80);
  });

  it("blocks production minting and force locks after season end", async function () {
    const { producer, combat, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await expect(token.connect(producer).mintEligible(playerA.address, 1))
      .to.be.revertedWithCustomError(token, "SeasonNotActive");
    await expect(token.connect(combat).lockBalance(playerA.address, 1))
      .to.be.revertedWithCustomError(token, "SeasonNotActive");
  });
});
