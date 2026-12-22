const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatEngine", function () {
  async function fixture() {
    const [owner, attacker, defender, outsider] = await ethers.getSigners();
    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 4 * 24 * 60 * 60;
    await manager.createSeason("Season 1", "S1", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(attacker.address, 1);
    for (let landId = 2; landId <= 7; landId++) {
      await minter.mint(defender.address, landId);
    }

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1"));
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Allocation = await ethers.getContractFactory("ForceAllocationEngine");
    const allocation = await Allocation.deploy(owner.address, await land.getAddress(), await manager.getAddress(), 1);
    await manager.setSeasonModule(1, await allocation.getAddress(), false, true);

    const Random = await ethers.getContractFactory("MockRandomnessProvider");
    const random = await Random.deploy(owner.address);

    const Combat = await ethers.getContractFactory("CombatEngine");
    const combat = await Combat.deploy(
      await land.getAddress(),
      await manager.getAddress(),
      await production.getAddress(),
      await token.getAddress(),
      await allocation.getAddress(),
      await random.getAddress(),
      1,
      1000,
      9000,
      5000,
      600
    );
    await manager.setSeasonModule(1, await combat.getAddress(), false, true);
    await allocation.setCombatEngine(await combat.getAddress());

    return { owner, attacker, defender, outsider, land, manager, token, production, allocation, random, combat, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("locks target production until randomness and transfers only the configured share on success", async function () {
    const { attacker, defender, token, production, allocation, random, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));
    await combat.connect(attacker).attack(2, ethers.parseEther("10"));

    expect(await token.eligibleBalanceOf(defender.address)).to.be.closeTo(ethers.parseEther("169"), ethers.parseEther("0.01"));
    expect(await token.lockedEligibleOf(defender.address)).to.be.closeTo(ethers.parseEther("169"), ethers.parseEther("0.01"));
    await expect(token.connect(defender).transfer(attacker.address, 1))
      .to.be.revertedWithCustomError(token, "LockedTokens");

    await random.fulfill(1, 0);
    expect(await token.eligibleBalanceOf(attacker.address)).to.be.closeTo(ethers.parseEther("253.5"), ethers.parseEther("0.01"));
    expect(await token.eligibleBalanceOf(defender.address)).to.be.closeTo(ethers.parseEther("84.5"), ethers.parseEther("0.01"));
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
  });

  it("returns all locked production on a failed attack", async function () {
    const { attacker, defender, token, production, allocation, random, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));
    await combat.connect(attacker).attack(2, ethers.parseEther("10"));
    await random.fulfill(1, 9999);

    expect(await token.eligibleBalanceOf(attacker.address)).to.be.closeTo(ethers.parseEther("169"), ethers.parseEther("0.01"));
    expect(await token.eligibleBalanceOf(defender.address)).to.be.closeTo(ethers.parseEther("169"), ethers.parseEther("0.01"));
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
  });

  it("consumes attempts on request and enforces five per UTC-aligned six-hour window", async function () {
    const { attacker, production, allocation, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));

    // A target parcel cannot receive a second simultaneous attack while its first attack is pending.
    await combat.connect(attacker).attack(2, ethers.parseEther("10"));
    await expect(combat.connect(attacker).attack(2, ethers.parseEther("10")))
      .to.be.revertedWithCustomError(allocation, "PendingAttack");
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1);
  });

  it("allows at most five requests per player in each six-hour UTC window", async function () {
    const { attacker, production, allocation, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));
    for (let landId = 2; landId <= 6; landId++) {
      await combat.connect(attacker).attack(landId, ethers.parseEther("10"));
    }
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(5);
    await expect(combat.connect(attacker).attack(7, ethers.parseEther("10")))
      .to.be.revertedWithCustomError(combat, "AttackLimitReached");
  });


  it("uses the selected attack reserve and the target parcel's defense snapshot", async function () {
    const { attacker, defender, token, production, allocation, random, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await production.connect(defender).claimProduction([2]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));
    await allocation.connect(defender).assignDefense(2, ethers.parseEther("50"));

    await combat.connect(attacker).attack(2, ethers.parseEther("100"));
    const attack = await combat.attacks(1);
    expect(attack.attackTokens).to.equal(ethers.parseEther("100"));
    expect(attack.defenseSnapshot).to.equal(ethers.parseEther("50"));
    expect(attack.successChanceBps).to.equal(6666);
    expect(await allocation.availableAttack(attacker.address)).to.equal(0);
    expect(await token.lockedEligibleOf(defender.address)).to.be.greaterThan(ethers.parseEther("50"));

    await random.fulfill(1, 9999);
    expect(await allocation.availableAttack(attacker.address)).to.equal(ethers.parseEther("100"));
    expect(await token.lockedEligibleOf(defender.address)).to.equal(ethers.parseEther("50"));
  });

  it("expires an unfulfilled request and releases the lock", async function () {
    const { attacker, defender, token, production, allocation, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));
    await combat.connect(attacker).attack(2, ethers.parseEther("10"));
    const requestedAt = Number((await combat.attacks(1)).requestedAt);
    await moveTo(requestedAt + 601);
    await combat.expireAttack(1);

    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(defender.address)).to.be.closeTo(ethers.parseEther("169"), ethers.parseEther("0.01"));
    expect(await combat.attacks(1).then(x => x.pending)).to.equal(false);
  });

  it("cancels a late fulfillment after season end without changing the historical eligible balance", async function () {
    const { attacker, defender, manager, token, production, allocation, random, combat, start } = await fixture();
    await moveTo(start + 7 * 24 * 60 * 60 + 3600);
    await production.connect(attacker).claimProduction([1]);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("100"));
    await combat.connect(attacker).attack(2, ethers.parseEther("10"));
    const season = await manager.seasons(1);
    const beforeEnd = Number(season.endTime) - 1;
    await moveTo(beforeEnd);
    const snapshotDefender = await token.eligibleBalanceAtTime(defender.address, season.endTime);
    await moveTo(Number(season.endTime) + 1);
    await random.fulfill(1, 0);

    expect(await token.eligibleBalanceAtTime(defender.address, season.endTime)).to.equal(snapshotDefender);
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(attacker.address)).to.be.closeTo(ethers.parseEther("169"), ethers.parseEther("0.01"));
  });
});
