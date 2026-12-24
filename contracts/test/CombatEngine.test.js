const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatEngine deterministic avatar combat", function () {
  async function fixture() {
    const [owner, attacker, defender, outsider] = await ethers.getSigners();

    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    const LandMinter = await ethers.getContractFactory("MockLandMinter");
    const landMinter = await LandMinter.deploy(await land.getAddress());
    await land.setSale(await landMinter.getAddress());
    for (let landId = 1; landId <= 14; landId++) {
      await landMinter.mint(
        landId === 1 || landId % 2 === 1 ? attacker.address : defender.address,
        landId
      );
    }

    const AvatarNFT = await ethers.getContractFactory("CombatAvatarNFT");
    const avatarNFT = await AvatarNFT.deploy(owner.address);
    const AvatarMinter = await ethers.getContractFactory("MockAvatarMinter");
    const avatarMinter = await AvatarMinter.deploy(await avatarNFT.getAddress());
    await avatarNFT.setSale(await avatarMinter.getAddress());
    await avatarMinter.mint(attacker.address, 1);
    await avatarMinter.mint(outsider.address, 1);

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const roundOffset = 5 * 60 * 60;
    const start = Math.ceil((now + 100 + roundOffset) / (6 * 60 * 60)) * (6 * 60 * 60) - roundOffset + 100;
    await manager.createSeason("Season 1", "S1", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const rate = ethers.parseUnits("10", 18);
    const production = await Production.deploy(
      await land.getAddress(),
      await manager.getAddress(),
      1,
      rate
    );
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Progression = await ethers.getContractFactory("LandProgression");
    const progression = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), await token.getAddress(), 1
    );
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);

    const Combat = await ethers.getContractFactory("CombatEngine");
    const combat = await Combat.deploy(
      await land.getAddress(),
      await avatarNFT.getAddress(),
      await manager.getAddress(),
      await production.getAddress(),
      await token.getAddress(),
      await progression.getAddress(),
      1
    );
    await manager.setSeasonModule(1, await combat.getAddress(), false, true);

    return {
      owner, attacker, defender, outsider, land, avatarNFT, avatarMinter,
      manager, token, production, progression, combat, start, rate
    };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("uses avatar count for attack force and parcel count for defense force", async function () {
    const { attacker, defender, avatarMinter, token, production, combat, start, rate } = await fixture();
    await moveTo(start + 3600);

    // Both wallets have 60 tokens. The attacker has two avatars; the defender has seven parcels.
    await production.connect(attacker).claimProduction([1, 3, 5, 7, 9, 11]);
    await production.connect(defender).claimProduction([4, 6, 8, 10, 12, 14]);
    await avatarMinter.mint(attacker.address, 1);

    await combat.connect(attacker).assignAttack(ethers.parseUnits("60", 18));
    await combat.connect(defender).setDefenseReserve(ethers.parseUnits("60", 18));
    const attackForce = ethers.parseUnits("60", 18) / 2n;
    const defenseForce = ethers.parseUnits("60", 18) / 7n;
    const expectedLoot = (rate * (attackForce - defenseForce)) / (attackForce * 2n);

    await expect(combat.connect(attacker).attack(2))
      .to.emit(combat, "AttackResolved")
      .withArgs(1, attacker.address, defender.address, 2, rate, attackForce, defenseForce, expectedLoot);

    const attack = await combat.attacks(1);
    expect(attack.attackForce).to.equal(attackForce);
    expect(attack.defenseForce).to.equal(defenseForce);
    expect(attack.stolenAmount).to.equal(expectedLoot);
    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(ethers.parseUnits("60", 18) + expectedLoot);
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(ethers.parseUnits("60", 18) + rate - expectedLoot);
  });

  it("allows a player with an avatar but no parcels to attack", async function () {
    const { attacker, defender, outsider, token, production, combat, start, rate } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await token.connect(attacker).transfer(outsider.address, rate);
    await combat.connect(outsider).assignAttack(rate);

    expect(await token.balanceOf(attacker.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(0);
    expect(await token.balanceOf(outsider.address)).to.equal(rate);
    expect(await token.eligibleBalanceOf(outsider.address)).to.equal(0);
    await expect(combat.connect(outsider).attack(2))
      .to.emit(combat, "AttackResolved")
      .withArgs(1, outsider.address, defender.address, 2, rate, rate, 0, rate / 2n);

    expect(await token.eligibleBalanceOf(outsider.address)).to.equal(rate / 2n);
  });

  it("rejects an attacker without a soulbound avatar", async function () {
    const { outsider, combat, start } = await fixture();
    await moveTo(start + 3600);
    // outsider has an avatar in this fixture; a fresh wallet does not.
    const [, , , , noAvatar] = await ethers.getSigners();
    await expect(combat.connect(noAvatar).attack(2))
      .to.be.revertedWithCustomError(combat, "AttackerNeedsAvatar");
    expect(await combat.attacksUsedInWindow(noAvatar.address)).to.equal(0);
    expect(outsider.address).not.to.equal(noAvatar.address);
  });

  it("conserves total supply and eligible balances when production is stolen", async function () {
    const { attacker, defender, token, production, combat, start, rate } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).assignAttack(rate);

    const supplyBefore = await token.totalSupply();
    const attackerBalanceBefore = await token.balanceOf(attacker.address);
    const defenderBalanceBefore = await token.balanceOf(defender.address);
    const attackerEligibleBefore = await token.eligibleBalanceOf(attacker.address);
    const defenderEligibleBefore = await token.eligibleBalanceOf(defender.address);

    await combat.connect(attacker).attack(2);

    const stolen = rate / 2n;
    expect(await token.totalSupply()).to.equal(supplyBefore + rate);
    expect(await token.balanceOf(attacker.address)).to.equal(attackerBalanceBefore + stolen);
    expect(await token.balanceOf(defender.address)).to.equal(defenderBalanceBefore + rate - stolen);
    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(attackerEligibleBefore + stolen);
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(defenderEligibleBefore + rate - stolen);
    expect(await token.eligibleBalanceOf(attacker.address) + await token.eligibleBalanceOf(defender.address))
      .to.equal(attackerEligibleBefore + defenderEligibleBefore + rate);
    expect(await token.lockedEligibleOf(defender.address)).to.equal(0);
  });

  it("does not consume an attempt when the target has no settled production yet", async function () {
    const { attacker, defender, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(defender).claimProduction([2]);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("1", 18));

    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "NoPendingProduction");
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(0);
  });

  it("returns zero loot when attack force does not exceed defense and still consumes the attempt", async function () {
    const { attacker, defender, token, production, combat, start, rate } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await production.connect(defender).claimProduction([4, 6, 8, 10, 12, 14]);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("8", 18));
    await combat.connect(defender).setDefenseReserve(ethers.parseUnits("60", 18));

    await expect(combat.connect(attacker).attack(2))
      .to.emit(combat, "AttackResolved")
      .withArgs(1, attacker.address, defender.address, 2, rate, ethers.parseUnits("8", 18), ethers.parseUnits("60", 18) / 7n, 0);

    expect(await token.eligibleBalanceOf(defender.address)).to.equal(ethers.parseUnits("60", 18) + rate);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1);
  });

  it("grants one attack per avatar per fixed six-hour round and one attack per target", async function () {
    const { attacker, avatarMinter, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("10", 18));

    await combat.connect(attacker).attack(2);
    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "TargetAlreadyAttackedThisWindow");
    await expect(combat.connect(attacker).attack(4))
      .to.be.revertedWithCustomError(combat, "AttackLimitReached");
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1);

    await avatarMinter.mint(attacker.address, 1);
    await combat.connect(attacker).attack(4);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(2);
    await expect(combat.connect(attacker).attack(6))
      .to.be.revertedWithCustomError(combat, "AttackLimitReached");
  });

  it("allows different players to attack the same parcel in the same round", async function () {
    const { attacker, defender, outsider, production, token, combat, start, rate } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1, 3]);
    await token.connect(attacker).transfer(outsider.address, ethers.parseUnits("10", 18));
    await combat.connect(attacker).assignAttack(ethers.parseUnits("10", 18));
    await combat.connect(outsider).assignAttack(ethers.parseUnits("10", 18));

    await combat.connect(attacker).attack(2);
    await moveTo(start + 7210);
    await expect(combat.connect(outsider).attack(2))
      .to.emit(combat, "AttackResolved")
      .withArgs(2, outsider.address, defender.address, 2,
        rate, ethers.parseUnits("10", 18), 0, rate / 2n);
  });

  it("does not allow attacking one's own parcel", async function () {
    const { attacker, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("10", 18));
    await expect(combat.connect(attacker).attack(1))
      .to.be.revertedWithCustomError(combat, "InvalidTarget");
  });

  it("applies the specialization surcharge and level-specific protection thresholds to both specializations", async function () {
    const { attacker, defender, token, production, progression, start } = await fixture();
    await moveTo(start + 4 * 60 * 60);
    await production.connect(attacker).claimProduction([1, 3, 5, 7, 9, 11, 13]);
    await production.connect(defender).claimProduction([2, 4, 6, 8, 10, 12, 14]);

    const levels = [
      { level: 2, required: 200, cost: "12.5" },
      { level: 3, required: 400, cost: "25" },
      { level: 4, required: 800, cost: "50" },
      { level: 5, required: 1600, cost: "100" }
    ];

    for (const [player, landId, specialization] of [
      [attacker, 1, 1], // Mining
      [defender, 2, 2]  // Defensive
    ]) {
      for (const entry of levels) {
        const before = await token.balanceOf(player.address);
        await progression.connect(player).upgradeLand(landId, specialization);
        const after = await token.balanceOf(player.address);
        expect(before - after).to.equal(ethers.parseUnits(entry.cost, 18));
        expect(await progression.defenseTokensFor100PercentOf(landId))
          .to.equal(ethers.parseUnits(String(entry.required), 18));
      }
    }

    expect(await progression.maximumDefenseReservePerParcelOf(attacker.address))
      .to.equal(ethers.parseUnits("1600", 18));
    expect(await progression.maximumDefenseReservePerParcelOf(defender.address))
      .to.equal(ethers.parseUnits("1760", 18));
  });

  it("uses the linear protection thresholds for parcels without specialization", async function () {
    const { defender, token, production, progression, start } = await fixture();
    await moveTo(start + 4 * 60 * 60);
    await production.connect(defender).claimProduction([2, 4, 6, 8, 10, 12, 14]);

    const levels = [
      { level: 2, required: 200, cost: "10" },
      { level: 3, required: 300, cost: "20" },
      { level: 4, required: 400, cost: "40" },
      { level: 5, required: 500, cost: "80" }
    ];
    for (const entry of levels) {
      const before = await token.balanceOf(defender.address);
      await progression.connect(defender).upgradeLand(2, 0);
      const after = await token.balanceOf(defender.address);
      expect(before - after).to.equal(ethers.parseUnits(entry.cost, 18));
      expect(await progression.defenseTokensFor100PercentOf(2))
        .to.equal(ethers.parseUnits(String(entry.required), 18));
    }
    expect(await progression.maximumDefenseReservePerParcelOf(defender.address))
      .to.equal(ethers.parseUnits("500", 18));
  });

  it("releases defense reserve six hours after assignment", async function () {
    const { attacker, production, combat, token, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).setDefenseReserve(ethers.parseUnits("10", 18));
    expect(await token.activeDefenseReserveOf(attacker.address)).to.equal(ethers.parseUnits("10", 18));
    expect(await token.freeBalanceOf(attacker.address)).to.equal(0);
    await moveTo(start + 3600 + 6 * 60 * 60 + 3);
    expect(await token.activeDefenseReserveOf(attacker.address)).to.equal(0);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(ethers.parseUnits("10", 18));
    await expect(combat.connect(attacker).setDefenseReserve(ethers.parseUnits("20", 18)))
      .to.be.revertedWithCustomError(token, "InsufficientFreeBalance");
    await combat.connect(attacker).setDefenseReserve(ethers.parseUnits("10", 18));
    expect(await token.activeDefenseReserveOf(attacker.address)).to.equal(ethers.parseUnits("10", 18));
  });

  it("uses global six-hour windows aligned to Argentina local time", async function () {
    const { attacker, production, token, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("10", 18));
    const firstWindow = await combat.currentAttackWindow(attacker.address);
    await combat.connect(attacker).attack(2);
    const nextWindowStart = (Number(firstWindow) + 1) * 6 * 60 * 60 - 5 * 60 * 60;
    // Ensure at least one complete production hour has accrued since the previous settlement.
    const reserveExpiry = await token.attackReserveUntil(attacker.address);
    await moveTo(Math.max(nextWindowStart + 1, Number(reserveExpiry) + 1));
    expect(await combat.currentAttackWindow(attacker.address)).to.be.greaterThan(firstWindow);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("10", 18));
    await combat.connect(attacker).attack(2);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1);
  });
  it("changes the global round exactly at 22:00, 04:00, 10:00 and 16:00 Argentina time", async function () {
    const { attacker, combat, start } = await fixture();
    await moveTo(start + 1);
    const firstWindow = await combat.currentAttackWindow(attacker.address);
    const nextBoundary = (Number(firstWindow) + 1) * 6 * 60 * 60 - 5 * 60 * 60;
    await moveTo(nextBoundary - 1);
    expect(await combat.currentAttackWindow(attacker.address)).to.equal(firstWindow);
    await moveTo(nextBoundary);
    expect(await combat.currentAttackWindow(attacker.address)).to.equal(firstWindow + 1n);
  });

  it("locks attack reserves for six hours and releases them automatically", async function () {
    const { attacker, token, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    const amount = ethers.parseUnits("10", 18);
    await combat.connect(attacker).assignAttack(amount);
    expect(await token.activeAttackReserveOf(attacker.address)).to.equal(amount);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(0);
    await expect(combat.connect(attacker).assignAttack(1))
      .to.be.revertedWithCustomError(token, "AttackReserveStillActive");
    await expect(combat.connect(attacker).setDefenseReserve(1))
      .to.be.revertedWithCustomError(token, "InsufficientFreeBalance");
    const [, , , , recipient] = await ethers.getSigners();
    await expect(token.connect(attacker).transfer(recipient.address, 1))
      .to.be.revertedWithCustomError(token, "LockedTokens");
    const expiry = await token.attackReserveUntil(attacker.address);
    await moveTo(Number(expiry));
    expect(await token.activeAttackReserveOf(attacker.address)).to.equal(0);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(amount);
    await token.connect(attacker).transfer(recipient.address, 1);
  });

  it("keeps attack and defense reserves disjoint and prevents spending reserved defense", async function () {
    const { attacker, token, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    const amount = ethers.parseUnits("10", 18);
    await production.connect(attacker).claimProduction([1]);
    await combat.connect(attacker).setDefenseReserve(amount);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(0);
    await expect(combat.connect(attacker).assignAttack(1))
      .to.be.revertedWithCustomError(token, "InsufficientFreeBalance");
    const [, , , , recipient] = await ethers.getSigners();
    await expect(token.connect(attacker).transfer(recipient.address, 1))
      .to.be.revertedWithCustomError(token, "LockedTokens");
    await combat.connect(attacker).setDefenseReserve(0);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(amount);
    await combat.connect(attacker).assignAttack(amount);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(0);
    expect(await token.defenseReserveOf(attacker.address)).to.equal(0);
  });

  it("starts parcels at level 1 and only defensive specialization raises the cap to 110%", async function () {
    const { attacker, defender, token, production, progression, start } = await fixture();
    await moveTo(start + 3600);
    expect(await progression.levelOf(1)).to.equal(1);
    expect(await progression.defenseCapOf(1)).to.equal(ethers.parseUnits("100", 18));
    await production.connect(attacker).claimProduction([1, 3, 5]);
    const supplyBefore = await token.totalSupply();
    await progression.connect(attacker).upgradeLand(1, 2); // Defensive
    await progression.connect(attacker).upgradeLand(3, 1); // Mining
    expect(await progression.levelOf(1)).to.equal(2);
    expect(await progression.levelOf(3)).to.equal(2);
    expect(await progression.defenseCapOf(1)).to.equal(ethers.parseUnits("110", 18));
    expect(await progression.defenseCapOf(3)).to.equal(ethers.parseUnits("100", 18));
    expect(await token.totalSupply()).to.equal(supplyBefore - ethers.parseUnits("25", 18));
    await expect(progression.connect(defender).upgradeLand(1, 2))
      .to.be.revertedWithCustomError(progression, "NotLandOwner");
    await expect(progression.connect(attacker).upgradeLand(1, 1))
      .to.be.revertedWithCustomError(progression, "SpecializationLocked");
  });

  it("caps defensive force at 110% only on a defensively specialized parcel", async function () {
    const { attacker, defender, token, avatarMinter, production, progression, combat, start } = await fixture();
    await moveTo(start + 22 * 3600);
    await production.connect(attacker).claimProduction([1]);
    await production.connect(defender).claimProduction([2, 4, 6, 8, 10, 12, 14]);
    await moveTo(start + 23 * 3600);
    const transferAmount = ethers.parseUnits("30", 18);
    await token.connect(attacker).transfer(defender.address, transferAmount);
    await progression.connect(defender).upgradeLand(2, 2);
    await combat.connect(defender).setDefenseReserve(ethers.parseUnits("1540", 18));
    await avatarMinter.mint(attacker.address, 1);
    await combat.connect(attacker).assignAttack(ethers.parseUnits("120", 18));

    const defensiveAttack = await combat.connect(attacker).attack(2);
    await expect(defensiveAttack).to.emit(combat, "AttackResolved")
      .withArgs(1, attacker.address, defender.address, 2, ethers.parseUnits("10", 18),
        ethers.parseUnits("60", 18), ethers.parseUnits("110", 18), 0);
    const basicAttack = await combat.connect(attacker).attack(4);
    await expect(basicAttack).to.emit(combat, "AttackResolved")
      .withArgs(2, attacker.address, defender.address, 4, ethers.parseUnits("10", 18),
        ethers.parseUnits("60", 18), ethers.parseUnits("100", 18), 0);
  });

  it("ignores unassigned wallet balances for both attack and defense force", async function () {
    const { attacker, defender, production, combat, start, rate } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    await production.connect(defender).claimProduction([4, 6, 8, 10, 12, 14]);
    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "AttackerNeedsAttackReserve");
    await combat.connect(attacker).assignAttack(rate);
    await expect(combat.connect(attacker).attack(2))
      .to.emit(combat, "AttackResolved")
      .withArgs(1, attacker.address, defender.address, 2, rate, rate, 0, rate / 2n);
  });

  it("clamps attack reserve expiry to season end when fewer than six hours remain", async function () {
    const { attacker, manager, token, production, combat } = await fixture();
    const [, , endTime] = await manager.seasons(1);
    await moveTo(Number(endTime) - 2 * 60 * 60);
    await production.connect(attacker).claimProduction([1]);
    const amount = ethers.parseUnits("5", 18);

    const balanceBeforeReserve = await token.balanceOf(attacker.address);
    await combat.connect(attacker).assignAttack(amount);

    expect(await token.attackReserveUntil(attacker.address)).to.equal(endTime);
    expect(await token.activeAttackReserveOf(attacker.address)).to.equal(amount);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(balanceBeforeReserve - amount);

    await moveTo(Number(endTime));
    expect(await token.activeAttackReserveOf(attacker.address)).to.equal(0);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(balanceBeforeReserve);
  });

  it("releases attack and defense reserves automatically at season end", async function () {
    const { attacker, manager, token, production, combat, start } = await fixture();
    await moveTo(start + 3600);
    await production.connect(attacker).claimProduction([1]);
    const amount = ethers.parseUnits("5", 18);
    await combat.connect(attacker).assignAttack(amount);
    await combat.connect(attacker).setDefenseReserve(amount);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(0);
    const [, , endTime] = await manager.seasons(1);
    await moveTo(Number(endTime));
    expect(await token.activeAttackReserveOf(attacker.address)).to.equal(0);
    expect(await token.activeDefenseReserveOf(attacker.address)).to.equal(0);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(ethers.parseUnits("10", 18));
  });

});
