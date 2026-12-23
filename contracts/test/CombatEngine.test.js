const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatEngine — immediate deterministic avatar combat", function () {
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
    await land.setSeasonClock(await manager.getAddress());

    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(defender.address, 1);
    await minter.mint(defender.address, 2);
    await minter.mint(defender.address, 3);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(
      await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1")
    );
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Allocation = await ethers.getContractFactory("ForceAllocationEngine");
    const allocation = await Allocation.deploy(
      owner.address, await land.getAddress(), await manager.getAddress(), 1
    );
    await manager.setSeasonModule(1, await allocation.getAddress(), false, true);

    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();
    const Shop = await ethers.getContractFactory("AvatarShop");
    const shop = await Shop.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await shop.setAvatarPrice(ethers.parseEther("1"));
    await shop.setRevenueRecipient(owner.address);
    await shop.enableSales();

    const Shield = await ethers.getContractFactory("ShieldEngine");
    const shield = await Shield.deploy(owner.address, await land.getAddress(), await manager.getAddress(), 1);
    await manager.setSeasonBurner(1, await shield.getAddress(), true);

    const Boost = await ethers.getContractFactory("AttackBoostEngine");
    const boost = await Boost.deploy(owner.address, await manager.getAddress());

    const Combat = await ethers.getContractFactory("CombatEngine");
    const combat = await Combat.deploy(
      await land.getAddress(),
      await manager.getAddress(),
      await production.getAddress(),
      await token.getAddress(),
      await allocation.getAddress(),
      await shop.getAddress(),
      await shield.getAddress(),
      await boost.getAddress(),
      1
    );
    await manager.setSeasonModule(1, await combat.getAddress(), false, false);
    await production.setCombatEngine(await combat.getAddress());
    await allocation.setCombatEngine(await combat.getAddress());
    await shop.setCombatEngine(await combat.getAddress());
    await boost.setCombatEngine(await combat.getAddress());

    // Owner is a test-only authorized minter to seed balances without changing production rules.
    await manager.setSeasonModule(1, owner.address, true, true);
    await moveTo(start);
    await token.connect(owner).mintEligible(attacker.address, ethers.parseEther("500"));
    await token.connect(owner).mintEligible(defender.address, ethers.parseEther("10"));

    await wld.mint(attacker.address, ethers.parseEther("10"));
    await wld.connect(attacker).approve(await shop.getAddress(), ethers.parseEther("10"));
    await shop.connect(attacker).buyAvatars(3);

    return { owner, attacker, defender, outsider, land, manager, token, production, allocation, wld, shop, shield, boost, combat, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("uses an identical capped base-force curve for attacker and defender at every level", async function () {
    const { combat } = await fixture();
    const costs = [10, 20, 40, 80, 160];
    for (let level = 1; level <= 5; level++) {
      const fullCost = ethers.parseEther(String(costs[level - 1]));
      expect(await combat.baseForceBps(level, fullCost)).to.equal(10_000);
      expect(await combat.baseForceBps(level, fullCost / 2n)).to.equal(5_000);
      expect(await combat.baseForceBps(level, fullCost * 2n)).to.equal(10_000);
    }
  });

  it("allows a combat-only wallet to attack immediately and transfers only the formula-based loot", async function () {
    const { owner, attacker, defender, token, production, allocation, shop, combat, start, wld } = await fixture();
    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));

    const pending = (await production.pendingProduction(1))[1];
    const expectedLoot = pending / 2n;
    const ownerRevenueBefore = await wld.balanceOf(owner.address);

    await combat.connect(attacker).attack(1, ethers.parseEther("10"));

    expect(await token.eligibleBalanceOf(attacker.address)).to.be.closeTo(ethers.parseEther("500") + expectedLoot, ethers.parseEther("0.001"));
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(ethers.parseEther("10"));
    expect(await shop.remainingAvatars(attacker.address)).to.equal(2);
    expect(await wld.balanceOf(owner.address)).to.equal(ownerRevenueBefore);
    const residualProduction = await production.pendingProduction(1);
    expect(residualProduction[1]).to.be.closeTo(pending - expectedLoot, ethers.parseEther("0.001"));
  });

  it("lets different attackers steal successive fractions of the same parcel's remaining pending production", async function () {
    const { owner, attacker, outsider, defender, token, production, allocation, shop, combat, start, wld } = await fixture();
    await token.connect(owner).mintEligible(outsider.address, ethers.parseEther("500"));
    await wld.mint(outsider.address, ethers.parseEther("1"));
    await wld.connect(outsider).approve(await shop.getAddress(), ethers.parseEther("1"));
    await shop.connect(outsider).buyAvatars(1);

    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("10"));
    await allocation.connect(outsider).assignAttack(ethers.parseEther("10"));
    const initialPending = (await production.pendingProduction(1))[1];

    await combat.connect(attacker).attack(1, ethers.parseEther("10"));
    const afterFirst = (await production.pendingProduction(1))[1];
    const firstLoot = initialPending - afterFirst;
    expect(afterFirst).to.be.closeTo(initialPending / 2n, ethers.parseEther("0.001"));

    await combat.connect(outsider).attack(1, ethers.parseEther("10"));
    const afterSecond = (await production.pendingProduction(1))[1];
    const secondLoot = afterFirst - afterSecond;
    expect(afterSecond).to.be.closeTo(afterFirst / 2n, ethers.parseEther("0.001"));
    expect(await token.eligibleBalanceOf(attacker.address)).to.be.closeTo(ethers.parseEther("500") + firstLoot, ethers.parseEther("0.001"));
    expect(await token.eligibleBalanceOf(outsider.address)).to.be.closeTo(ethers.parseEther("500") + secondLoot, ethers.parseEther("0.001"));
    expect(await token.eligibleBalanceOf(defender.address)).to.equal(ethers.parseEther("10"));

    await production.connect(defender).claimProduction([1]);
    expect(await token.eligibleBalanceOf(defender.address)).to.be.closeTo(
      ethers.parseEther("10") + afterSecond,
      ethers.parseEther("0.001")
    );
    expect((await production.pendingProduction(1))[1]).to.equal(0);
  });

  it("uses one avatar per attack and prevents the same wallet attacking one parcel twice in its window", async function () {
    const { attacker, production, allocation, combat, start } = await fixture();
    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await combat.connect(attacker).attack(1, ethers.parseEther("10"));

    await expect(combat.connect(attacker).attack(1, ethers.parseEther("10")))
      .to.be.revertedWithCustomError(combat, "AttackWindowTargetAlreadyUsed");
    const residual = await production.pendingProduction(1);
    expect(residual[1]).to.be.greaterThan(0);
  });

  it("commits a separate part of the six-hour reserve for each avatar attack without burning tokens", async function () {
    const { attacker, token, allocation, combat, shop, start } = await fixture();
    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("20"));

    await combat.connect(attacker).attack(1, ethers.parseEther("10"));
    await combat.connect(attacker).attack(2, ethers.parseEther("10"));
    await expect(combat.connect(attacker).attack(3, ethers.parseEther("10")))
      .to.be.revertedWithCustomError(allocation, "InsufficientAttackReserve");

    expect(await allocation.attackCommitted(attacker.address)).to.equal(ethers.parseEther("20"));
    expect(await allocation.availableAttack(attacker.address)).to.equal(0);
    expect(await allocation.attackAllocated(attacker.address)).to.equal(ethers.parseEther("20"));
    const balanceBeforeRelease = await token.balanceOf(attacker.address);
    expect(balanceBeforeRelease).to.be.greaterThanOrEqual(ethers.parseEther("500"));
    expect(await token.lockedEligibleOf(attacker.address)).to.equal(ethers.parseEther("20"));
    expect(await shop.remainingAvatars(attacker.address)).to.equal(1);

    // Tokens remain in the wallet and stay locked until the six-hour window expires.
    const end = await allocation.attackWindowEndsAt(attacker.address);
    await moveTo(Number(end) + 1);
    await allocation.releaseExpiredAttack(attacker.address);
    expect(await allocation.attackAllocated(attacker.address)).to.equal(0);
    expect(await allocation.attackCommitted(attacker.address)).to.equal(0);
    expect(await token.lockedEligibleOf(attacker.address)).to.equal(0);
    expect(await token.balanceOf(attacker.address)).to.equal(balanceBeforeRelease);
  });

  it("makes a 100% versus 100% tie favor the defender", async function () {
    const { attacker, defender, token, allocation, combat, start } = await fixture();
    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await allocation.connect(defender).assignDefense(1, ethers.parseEther("10"));

    const before = await token.eligibleBalanceOf(attacker.address);
    await combat.connect(attacker).attack(1, ethers.parseEther("10"));
    expect(await token.eligibleBalanceOf(attacker.address)).to.equal(before);
  });

  it("adds 25 percentage points for at most five attacks in a boosted window", async function () {
    const { owner, attacker, defender, allocation, boost, combat, start } = await fixture();
    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await allocation.connect(defender).assignDefense(1, ethers.parseEther("10"));
    await boost.connect(owner).grantBoosters(attacker.address, 1);

    const tx = await combat.connect(attacker).attackWithBooster(1, ethers.parseEther("8"));
    const receipt = await tx.wait();
    const parsed = receipt.logs
      .map(log => { try { return combat.interface.parseLog(log); } catch { return null; } })
      .find(log => log && log.name === "AttackResolved");
    expect(parsed.args.attackForceBps).to.equal(10_500);
    expect(parsed.args.success).to.equal(true);
    expect(await boost.boostedAttacksRemaining(attacker.address)).to.equal(4);
    expect(await boost.chargesUsedOnCurrentItem(attacker.address)).to.equal(1);

    // The same activated charge automatically boosts later attacks in the same six-hour window.
    const secondTx = await combat.connect(attacker).attackWithBooster(2, ethers.parseEther("8"));
    const secondReceipt = await secondTx.wait();
    const secondEvent = secondReceipt.logs
      .map(log => { try { return combat.interface.parseLog(log); } catch { return null; } })
      .find(log => log && log.name === "AttackResolved");
    expect(secondEvent.args.attackForceBps).to.equal(10_500);
    expect(await boost.boostedAttacksRemaining(attacker.address)).to.equal(3);
  });

  it("uses the second booster charge in the next window and starts the 12-hour cooldown", async function () {
    const { owner, attacker, allocation, shop, boost, combat, start } = await fixture();
    await boost.connect(owner).grantBoosters(attacker.address, 1);
    const firstAttack = start + 5 * 24 * 60 * 60 + 3600;
    await moveTo(firstAttack);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await combat.connect(attacker).attackWithBooster(1, ethers.parseEther("10"));
    const firstWindowEnd = await shop.windowEndsAt(attacker.address);

    await moveTo(Number(firstWindowEnd) + 1);
    await shop.connect(attacker).buyAvatars(1);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await combat.connect(attacker).attackWithBooster(2, ethers.parseEther("10"));

    expect(await boost.boosterItems(attacker.address)).to.equal(0);
    expect(await boost.chargesUsedOnCurrentItem(attacker.address)).to.equal(0);
    const secondWindowStart = await shop.windowStartedAt(attacker.address);
    expect(await boost.cooldownUntil(attacker.address)).to.equal(secondWindowStart + 18n * 60n * 60n);
  });

  it("rejects attacks against an active shield without consuming an avatar", async function () {
    const { attacker, defender, allocation, shield, shop, combat, start } = await fixture();
    await moveTo(start + 5 * 24 * 60 * 60 + 3600);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await shield.connect(defender).activateShield(1);

    await expect(combat.connect(attacker).attack(1, ethers.parseEther("10")))
      .to.be.revertedWithCustomError(combat, "ShieldActive");
    expect(await shop.remainingAvatars(attacker.address)).to.equal(3);
    expect(await shield.isShieldActive(1)).to.equal(true);
  });

  it("enforces the six-hour post-shield cooldown and two activations per rolling day", async function () {
    const { owner, defender, shield, start } = await fixture();
    const first = start + 5 * 24 * 60 * 60 + 3600;
    await moveTo(first);
    await shield.connect(defender).activateShield(1);
    await moveTo(first + 3 * 60 * 60);
    await expect(shield.connect(defender).activateShield(1))
      .to.be.revertedWithCustomError(shield, "ShieldCooldown");
    await shield.connect(owner).grantShieldCredits(defender.address, 1);
    await moveTo(first + 9 * 60 * 60);
    await shield.connect(defender).activateShield(1);
    expect(await shield.activationsInLast24Hours(1)).to.equal(2);
    await moveTo(first + 12 * 60 * 60);
    await expect(shield.connect(defender).activateShield(1))
      .to.be.revertedWithCustomError(shield, "ShieldCooldown");
  });

  it("freezes avatar expiry while the global emergency pause is active", async function () {
    const { attacker, manager, allocation, shop, combat, start } = await fixture();
    const firstAttack = start + 5 * 24 * 60 * 60 + 3600;
    await moveTo(firstAttack);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await combat.connect(attacker).attack(1, ethers.parseEther("10"));
    await manager.pauseGame("emergency");
    const frozen = await manager.gameTimestamp();
    const pausedBlock = await ethers.provider.getBlock("latest");

    await moveTo(pausedBlock.timestamp + 8 * 60 * 60);
    expect(await manager.gameTimestamp()).to.equal(frozen);
    expect(await shop.remainingAvatars(attacker.address)).to.equal(2);

    await manager.resumeGame("resolved");
    await moveTo(pausedBlock.timestamp + 14 * 60 * 60 + 1);
    expect(await shop.remainingAvatars(attacker.address)).to.equal(0);
  });

  it("freezes an active shield and its cooldown clock during the global pause", async function () {
    const { defender, manager, shield, start } = await fixture();
    const shieldStart = start + 5 * 24 * 60 * 60 + 3600;
    await moveTo(shieldStart);
    await shield.connect(defender).activateShield(1);
    await manager.pauseGame("security review");
    const pausedBlock = await ethers.provider.getBlock("latest");

    await moveTo(pausedBlock.timestamp + 5 * 60 * 60);
    expect(await shield.isShieldActive(1)).to.equal(true);

    await manager.resumeGame("review complete");
    await moveTo(pausedBlock.timestamp + 8 * 60 * 60 + 1);
    expect(await shield.isShieldActive(1)).to.equal(false);
  });

  it("expires every unused avatar six hours after the first attack", async function () {
    const { attacker, allocation, shop, combat, start } = await fixture();
    const firstAttack = start + 5 * 24 * 60 * 60 + 3600;
    await moveTo(firstAttack);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await combat.connect(attacker).attack(1, ethers.parseEther("10"));
    expect(await shop.remainingAvatars(attacker.address)).to.equal(2);

    const windowEnd = await shop.windowEndsAt(attacker.address);
    await moveTo(Number(windowEnd) + 1);
    expect(await shop.remainingAvatars(attacker.address)).to.equal(0);
  });

  it("keeps attack force locked for the six-hour window and releases it after expiry", async function () {
    const { attacker, token, allocation, combat, start } = await fixture();
    const firstAttack = start + 5 * 24 * 60 * 60 + 3600;
    await moveTo(firstAttack);
    await allocation.connect(attacker).assignAttack(ethers.parseEther("500"));
    await combat.connect(attacker).attack(1, ethers.parseEther("10"));

    await expect(allocation.connect(attacker).withdrawAttack(ethers.parseEther("1")))
      .to.be.revertedWithCustomError(allocation, "AttackWindowActive");
    expect(await token.lockedEligibleOf(attacker.address)).to.equal(ethers.parseEther("500"));

    const windowEnd = await allocation.attackWindowEndsAt(attacker.address);
    await moveTo(Number(windowEnd));
    await allocation.releaseExpiredAttack(attacker.address);
    expect(await allocation.attackAllocated(attacker.address)).to.equal(0);
    expect(await token.lockedEligibleOf(attacker.address)).to.equal(0);
  });
});
