const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ForceAllocationEngine", function () {
  async function fixture() {
    const [owner, playerA, playerB, combatOperator, outsider] = await ethers.getSigners();
    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 4 * 24 * 60 * 60;
    await manager.createSeason("Season 1", "S1", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);
    await land.setSeasonClock(await manager.getAddress());

    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(playerA.address, 1);
    await minter.mint(playerB.address, 2);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(
      await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1")
    );
    await manager.setSeasonModule(1, await production.getAddress(), true, false);
    await manager.setSeasonBurner(1, await production.getAddress(), true);

    const Allocation = await ethers.getContractFactory("ForceAllocationEngine");
    const allocation = await Allocation.deploy(
      owner.address, await land.getAddress(), await manager.getAddress(), 1
    );
    await manager.setSeasonModule(1, await allocation.getAddress(), false, true);
    await manager.setSeasonModule(1, owner.address, true, true);
    await allocation.setCombatEngine(combatOperator.address);

    return { owner, playerA, playerB, combatOperator, outsider, land, manager, token, production, allocation, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("reserves eligible tokens for attack and defense without removing ranking eligibility", async function () {
    const { playerA, playerB, token, production, allocation, start } = await fixture();
    await moveTo(start + 10 * 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);

    await allocation.connect(playerA).assignAttack(ethers.parseEther("4"));
    await allocation.connect(playerB).assignDefense(2, ethers.parseEther("6"));

    expect(await allocation.attackAllocated(playerA.address)).to.equal(ethers.parseEther("4"));
    expect(await allocation.defenseAllocated(2)).to.equal(ethers.parseEther("6"));
    expect(await allocation.availableAttack(playerA.address)).to.equal(ethers.parseEther("4"));
    expect(await token.eligibleBalanceOf(playerA.address)).to.be.closeTo(ethers.parseEther("10"), ethers.parseEther("0.01"));
    expect(await token.eligibleBalanceOf(playerB.address)).to.be.closeTo(ethers.parseEther("10"), ethers.parseEther("0.01"));
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(ethers.parseEther("4"));
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(ethers.parseEther("6"));
  });

  it("uses bought tokens for attack and defense without changing ranking eligibility", async function () {
    const { playerA, playerB, token, production, allocation, start } = await fixture();
    await moveTo(start + 10 * 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);

    // A transfers four earned tokens to B. Ordinary receipts are non-eligible for B.
    await token.connect(playerA).transfer(playerB.address, ethers.parseEther("4"));
    expect(await token.eligibleBalanceOf(playerA.address)).to.be.closeTo(ethers.parseEther("6"), ethers.parseEther("0.01"));
    expect(await token.eligibleBalanceOf(playerB.address)).to.be.closeTo(ethers.parseEther("10"), ethers.parseEther("0.01"));

    // The same lock rule applies to both roles: non-eligible balance is reserved first.
    await allocation.connect(playerA).assignAttack(ethers.parseEther("4"));
    await allocation.connect(playerB).assignDefense(2, ethers.parseEther("14"));

    expect(await token.eligibleBalanceOf(playerA.address)).to.be.closeTo(ethers.parseEther("6"), ethers.parseEther("0.01"));
    expect(await token.eligibleBalanceOf(playerB.address)).to.be.closeTo(ethers.parseEther("10"), ethers.parseEther("0.01"));
    expect(await token.lockedNonEligibleOf(playerB.address)).to.equal(ethers.parseEther("4"));
    expect(await token.lockedEligibleOf(playerB.address)).to.be.closeTo(ethers.parseEther("10"), ethers.parseEther("0.01"));
  });

  it("spends non-eligible market balance before eligible ranking balance", async function () {
    const { playerA, playerB, token, production, start } = await fixture();
    await moveTo(start + 10 * 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);

    await token.connect(playerB).transfer(playerA.address, ethers.parseEther("5"));
    const eligibleBefore = await token.eligibleBalanceOf(playerA.address);
    expect(await token.balanceOf(playerA.address)).to.be.greaterThan(eligibleBefore);

    await production.connect(playerA).upgradeLand(1);
    const eligibleAfter = await token.eligibleBalanceOf(playerA.address);
    const eligibleBurned = eligibleBefore - eligibleAfter;
    // The five transferred (non-eligible) tokens are consumed before any eligible score.
    expect(eligibleBurned).to.be.closeTo(ethers.parseEther("5"), ethers.parseEther("0.02"));
  });

  it("commits only available attack reserve and snapshots parcel defense", async function () {
    const { playerA, playerB, combatOperator, allocation, production, start } = await fixture();
    await moveTo(start + 7 * 24 * 3600 + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);
    await allocation.connect(playerA).assignAttack(ethers.parseEther("8"));
    await allocation.connect(playerB).assignDefense(2, ethers.parseEther("5"));

    const snapshot = await allocation.connect(combatOperator).beginAttack.staticCall(
      playerA.address, 2, ethers.parseEther("6")
    );
    expect(snapshot[0]).to.equal(playerB.address);
    expect(snapshot[1]).to.equal(ethers.parseEther("5"));

    await allocation.connect(combatOperator).beginAttack(playerA.address, 2, ethers.parseEther("6"));
    expect(await allocation.availableAttack(playerA.address)).to.equal(ethers.parseEther("2"));
    expect(await allocation.landHasPendingAttack(2)).to.equal(true);
    expect(await allocation.pendingDefenseSnapshot(2)).to.equal(ethers.parseEther("5"));
    await expect(allocation.connect(playerB).withdrawDefense(2, 1))
      .to.be.revertedWithCustomError(allocation, "PendingAttack");

    await expect(allocation.connect(combatOperator).finishAttack(playerA.address, 2, ethers.parseEther("5")))
      .to.be.revertedWithCustomError(allocation, "InvalidAttackCommitment");
    await allocation.connect(combatOperator).finishAttack(playerA.address, 2, ethers.parseEther("6"));
    expect(await allocation.availableAttack(playerA.address)).to.equal(ethers.parseEther("2"));
    expect(await allocation.attackCommitted(playerA.address)).to.equal(ethers.parseEther("6"));
    expect(await allocation.landHasPendingAttack(2)).to.equal(false);
    expect(await allocation.pendingDefenseSnapshot(2)).to.equal(0);
  });

  it("allows force top-ups during the original attack window without reusing committed tokens or extending the timer", async function () {
    const { playerA, playerB, combatOperator, land, token, production, allocation, start } = await fixture();
    const minter = await ethers.getContractAt("MockLandMinter", await land.sale());
    await minter.mint(playerB.address, 3);
    const conflictStart = start + 5 * 24 * 60 * 60;

    await moveTo(conflictStart + 3600);
    await production.connect(playerA).claimProduction([1]);
    await allocation.connect(playerA).assignAttack(ethers.parseEther("10"));
    await allocation.connect(combatOperator).beginAttack(playerA.address, 2, ethers.parseEther("5"));
    await allocation.connect(combatOperator).finishAttack(playerA.address, 2, ethers.parseEther("5"));
    const originalEnd = await allocation.attackWindowEndsAt(playerA.address);
    expect(await allocation.attackCommitted(playerA.address)).to.equal(ethers.parseEther("5"));

    await moveTo(conflictStart + 2 * 3600);
    await allocation.connect(playerA).assignAttack(ethers.parseEther("5"));
    expect(await allocation.attackWindowEndsAt(playerA.address)).to.equal(originalEnd);
    expect(await allocation.availableAttack(playerA.address)).to.equal(ethers.parseEther("10"));

    await allocation.connect(combatOperator).beginAttack(playerA.address, 3, ethers.parseEther("10"));
    await allocation.connect(combatOperator).finishAttack(playerA.address, 3, ethers.parseEther("10"));
    expect(await allocation.attackCommitted(playerA.address)).to.equal(ethers.parseEther("15"));
    expect(await allocation.availableAttack(playerA.address)).to.equal(0);
  });

  it("prevents one attack reserve from backing simultaneous pending attacks", async function () {
    const { playerA, playerB, combatOperator, allocation, land, start, production, owner } = await fixture();
    const minter = await ethers.getContractAt("MockLandMinter", await land.sale());
    await minter.mint(owner.address, 3);
    await moveTo(start + 7 * 24 * 3600 + 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);
    await allocation.connect(playerA).assignAttack(ethers.parseEther("5"));
    await allocation.connect(combatOperator).beginAttack(playerA.address, 2, ethers.parseEther("4"));
    await expect(allocation.connect(combatOperator).beginAttack(playerA.address, 3, ethers.parseEther("2")))
      .to.be.revertedWithCustomError(allocation, "InsufficientAttackReserve");
  });

  it("releases assignments only when the owner withdraws and rejects overspending", async function () {
    const { playerA, playerB, token, production, allocation, start } = await fixture();
    await moveTo(start + 10 * 3600);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);
    await allocation.connect(playerA).assignAttack(ethers.parseEther("4"));
    await expect(allocation.connect(playerA).assignAttack(ethers.parseEther("7")))
      .to.be.revertedWithCustomError(token, "InsufficientUnlockedEligibleBalance");

    await allocation.connect(playerA).withdrawAttack(ethers.parseEther("3"));
    expect(await allocation.attackAllocated(playerA.address)).to.equal(ethers.parseEther("1"));
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(ethers.parseEther("1"));
  });

  it("has no obsolete global 500-token attack cap; available balance is the limit", async function () {
    const { owner, playerA, token, allocation, start } = await fixture();
    await moveTo(start + 3600);
    await token.connect(owner).mintEligible(playerA.address, ethers.parseEther("1000"));
    await allocation.connect(playerA).assignAttack(ethers.parseEther("1000"));
    expect(await allocation.attackAllocated(playerA.address)).to.equal(ethers.parseEther("1000"));
  });

  it("keeps defensive top-ups inside the original six-hour lock and releases them together", async function () {
    const { playerB, token, production, allocation, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(playerB).claimProduction([2]);
    await allocation.connect(playerB).assignDefense(2, ethers.parseEther("1"));
    const originalEnd = await allocation.defenseLockUntil(2);

    await moveTo(start + 2 * 3600);
    await production.connect(playerB).claimProduction([2]);
    await allocation.connect(playerB).assignDefense(2, ethers.parseEther("1"));
    expect(await allocation.defenseLockUntil(2)).to.equal(originalEnd);

    await moveTo(Number(originalEnd));
    await allocation.releaseExpiredDefense(2);
    expect(await allocation.defenseAllocated(2)).to.equal(0);
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(0);
  });

  it("releases attack and defense locks in their original token composition when windows expire out of order", async function () {
    const { playerA, playerB, combatOperator, token, production, allocation, land, start } = await fixture();
    const minter = await ethers.getContractAt("MockLandMinter", await land.sale());
    await minter.mint(playerB.address, 3);

    const conflictStart = start + 5 * 24 * 60 * 60;
    const defenseOneStart = conflictStart + 3600;
    await moveTo(defenseOneStart);
    await production.connect(playerA).claimProduction([1]);
    await production.connect(playerB).claimProduction([2]);
    await token.connect(playerA).transfer(playerB.address, ethers.parseEther("20"));

    await allocation.connect(playerB).assignDefense(2, ethers.parseEther("20"));
    const defenseOneEnd = await allocation.defenseLockUntil(2);
    expect(await token.lockedNonEligibleOf(playerB.address)).to.equal(ethers.parseEther("20"));

    const attackStart = defenseOneStart + 3600;
    await moveTo(attackStart);
    await allocation.connect(playerB).assignAttack(ethers.parseEther("10"));
    await allocation.connect(combatOperator).beginAttack(playerB.address, 1, ethers.parseEther("10"));
    await allocation.connect(combatOperator).finishAttack(playerB.address, 1, ethers.parseEther("10"));
    const attackEnd = await allocation.attackWindowEndsAt(playerB.address);
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(ethers.parseEther("10"));

    const defenseTwoStart = attackStart + 3600;
    await moveTo(defenseTwoStart);
    await token.connect(playerA).transfer(playerB.address, ethers.parseEther("5"));
    await allocation.connect(playerB).assignDefense(3, ethers.parseEther("5"));
    const defenseTwoEnd = await allocation.defenseLockUntil(3);

    await moveTo(Number(defenseOneEnd));
    await allocation.releaseExpiredDefense(2);
    expect(await token.lockedNonEligibleOf(playerB.address)).to.equal(ethers.parseEther("5"));
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(ethers.parseEther("10"));

    await moveTo(Number(attackEnd));
    await allocation.releaseExpiredAttack(playerB.address);
    expect(await allocation.attackAllocated(playerB.address)).to.equal(0);
    expect(await allocation.attackCommitted(playerB.address)).to.equal(0);
    expect(await token.lockedNonEligibleOf(playerB.address)).to.equal(ethers.parseEther("5"));
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(0);
    expect(await allocation.defenseAllocated(3)).to.equal(ethers.parseEther("5"));

    await moveTo(Number(defenseTwoEnd));
    await allocation.releaseExpiredDefense(3);
    expect(await token.lockedNonEligibleOf(playerB.address)).to.equal(0);
    expect(await token.lockedEligibleOf(playerB.address)).to.equal(0);
  });

  it("does not let an unrelated wallet allocate another player's parcel defense", async function () {
    const { outsider, allocation, start } = await fixture();
    await moveTo(start + 3600);
    await expect(allocation.connect(outsider).assignDefense(2, 1))
      .to.be.revertedWithCustomError(allocation, "OnlyLandOwner");
  });
});
