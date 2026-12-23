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
    const start = now + 100;
    await manager.createSeason("Season 1", "S1", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(attacker.address, 1);
    for (let landId = 2; landId <= 14; landId++) {
      await minter.mint(landId % 2 === 0 ? defender.address : attacker.address, landId);
    }

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, 10);
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Random = await ethers.getContractFactory("MockRandomnessProvider");
    const random = await Random.deploy(owner.address);

    const Combat = await ethers.getContractFactory("CombatEngine");
    const combat = await Combat.deploy(
      await land.getAddress(),
      await manager.getAddress(),
      await production.getAddress(),
      await token.getAddress(),
      await random.getAddress(),
      1,
      1000,
      9000,
      5000,
      600
    );
    await manager.setSeasonModule(1, await combat.getAddress(), false, true);

    return { owner, attacker, defender, outsider, land, manager, token, production, random, combat, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("compares attacker and defender eligible holdings per parcel symmetrically", async function () {
    const { attacker, defender, production, combat, start } = await fixture();
    await moveTo(start + 3600);

    // Both players own seven parcels and hold 60 eligible tokens.
    // The target parcel's unclaimed production is excluded from defense.
    await production.connect(attacker).claimProduction([1, 3, 5, 7, 9, 11]);
    await production.connect(defender).claimProduction([4, 6, 8, 10, 12, 14]);
    await combat.connect(attacker).attack(2);

    const attack = await combat.attacks(1);
    expect(attack.successChanceBps).to.equal(5000);
  });

  it("does not allow a landless wallet holding ordinary market-like tokens to attack", async function () {
    const { attacker, outsider, token, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await token.connect(attacker).transfer(outsider.address, 10);

    expect(await token.balanceOf(outsider.address)).to.equal(10);
    expect(await token.eligibleBalanceOf(outsider.address)).to.equal(0);
    await expect(combat.connect(outsider).attack(2))
      .to.be.revertedWithCustomError(combat, "AttackerNeedsLand");
  });

  it("locks target production until randomness and transfers only the configured share on success", async function () {
    const { attacker, defender, token, production, random, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).attack(2);

    expect(await token.eligibleBalanceOf(defender.address)).to.equal(10);
    expect(await token.lockedEligibleOf(defender.address)).to.equal(10);
    await expect(token.connect(defender).transfer(attacker.address, 1))
      .to.be.revertedWithCustomError(token, "LockedTokens");

    await random.fulfill(1, 0);
    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(15);
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(5);
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
  });

  it("returns all locked production on a failed attack", async function () {
    const { attacker, defender, token, production, random, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).attack(2);
    await random.fulfill(1, 9999);

    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(10);
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(10);
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
  });

  it("consumes attempts on request and enforces five per UTC-aligned six-hour window", async function () {
    const { attacker, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);

    // One target parcel can only be attacked once before its accrued production is settled.
    await combat.connect(attacker).attack(2);
    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "NoPendingProduction");
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1);
  });

  it("allows at most five requests per player in each six-hour UTC window", async function () {
    const { attacker, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    for (const landId of [2, 4, 6, 8, 10]) {
      await combat.connect(attacker).attack(landId);
    }
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(5);
    await expect(combat.connect(attacker).attack(12))
      .to.be.revertedWithCustomError(combat, "AttackLimitReached");
  });

  it("expires an unfulfilled request and releases the lock", async function () {
    const { attacker, defender, token, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).attack(2);
    const requestedAt = Number((await combat.attacks(1)).requestedAt);
    await moveTo(requestedAt + 601);
    await combat.expireAttack(1);

    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(10);
    expect(await combat.attacks(1).then(x => x.pending)).to.equal(false);
  });

  it("cancels a late fulfillment after season end without changing the historical eligible balance", async function () {
    const { attacker, defender, manager, token, production, random, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).attack(2);
    const season = await manager.seasons(1);
    const beforeEnd = Number(season.endTime) - 1;
    await moveTo(beforeEnd);
    const snapshotDefender = await token.eligibleBalanceAtTime(defender.address, season.endTime);
    await moveTo(Number(season.endTime) + 1);
    await random.fulfill(1, 0);

    expect(await token.eligibleBalanceAtTime(defender.address, season.endTime)).to.equal(snapshotDefender);
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(10);
  });
});
