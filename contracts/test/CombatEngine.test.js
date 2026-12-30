const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatEngine · reglas globales y producción no reclamada", function () {
  async function fixture(options = {}) {
    const [owner, attacker, defender, secondAttacker, noAvatar] = await ethers.getSigners();
    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const LandMinter = await ethers.getContractFactory("MockLandMinter");
    const landMinter = await LandMinter.deploy(await land.getAddress());
    await land.setSale(await landMinter.getAddress());

    const AvatarNFT = await ethers.getContractFactory("CombatAvatarNFT");
    const avatars = await AvatarNFT.deploy(owner.address);
    await avatars.configureSeasonIdentity(1);
    const AvatarMinter = await ethers.getContractFactory("MockAvatarMinter");
    const avatarMinter = await AvatarMinter.deploy(await avatars.getAddress());
    await avatars.setSale(await avatarMinter.getAddress());
    await avatarMinter.mint(attacker.address, 1);
    await avatarMinter.mint(attacker.address, 1);
    await avatarMinter.mint(secondAttacker.address, 1);

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const seasonStart = now + 100;
    await manager["createSeason(string,string,uint64,uint64)"]("Season 1", "S1", seasonStart, 6);
    const season = await manager.seasons(1);
    await manager.setSeasonAvatarNFT(1, await avatars.getAddress());
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const Progression = await ethers.getContractFactory("LandProgression");
    const progression = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), await token.getAddress(), 1, owner.address, ethers.ZeroAddress
    );
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const rate = ethers.parseUnits("10", 18);
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, rate);
    await production.setLandProgression(await progression.getAddress());
    await progression.setProductionEngine(await production.getAddress());
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Combat = await ethers.getContractFactory("CombatEngine");
    const combat = await Combat.deploy(
      await land.getAddress(), await avatars.getAddress(), await manager.getAddress(),
      await production.getAddress(), await token.getAddress(), await progression.getAddress(), 1
    );
    await manager.setSeasonModule(1, await combat.getAddress(), false, true);
    const ConsumablesMock = await ethers.getContractFactory("MockCombatConsumables");
    const consumables = await ConsumablesMock.deploy(1, await land.getAddress(), await combat.getAddress(), await manager.getAddress());
    await combat.setConsumables(await consumables.getAddress());

    const phaseTwoStart = seasonStart + 2 * 24 * 60 * 60;
    await moveTo(options.phaseOne ? seasonStart + 1 : phaseTwoStart);
    await landMinter.mint(attacker.address, 1);
    await landMinter.mint(defender.address, 2);
    await landMinter.mint(secondAttacker.address, 3);
    await landMinter.mint(attacker.address, 4);
    await landMinter.mint(defender.address, 5);
    const gameplayStart = (await ethers.provider.getBlock("latest")).timestamp;

    return {
      owner, attacker, defender, secondAttacker, noAvatar, land, landMinter, avatars,
      avatarMinter, manager, token, progression, production, combat, consumables, seasonStart,
      start: gameplayStart, phaseTwoStart, rate
    };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  async function mintEligibleFromProduction(production, token, account, amount) {
    const address = await production.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [address]);
    await ethers.provider.send("hardhat_setBalance", [address, ethers.toBeHex(ethers.parseEther("1"))]);
    const signer = await ethers.getSigner(address);
    await token.connect(signer).mintEligibleForProduction(account, amount);
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [address]);
  }

  it("blocks attacks during the first production-only phase", async function () {
    const { attacker, combat } = await fixture({ phaseOne: true });
    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "AttacksNotEnabled");
  });

  it("derives attack force from current wallet CLY divided by avatar count; defense is automatic", async function () {
    const { attacker, production, token, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("150", 18));
    const balance = await token.balanceOf(attacker.address);
    expect(balance).to.be.greaterThanOrEqual(ethers.parseUnits("210", 18));
    expect(balance).to.be.lessThan(ethers.parseUnits("210.1", 18));

    const tx = await combat.connect(attacker).attack(2);
    await expect(tx).to.emit(combat, "AttackResolved");
    const result = await combat.attacks(1);
    expect(result.productionAvailable).to.be.greaterThanOrEqual(ethers.parseUnits("30", 18));
    expect(result.productionAvailable).to.be.lessThan(ethers.parseUnits("30.1", 18));
    expect(result.attackForce).to.equal(ethers.parseUnits("40", 18));
    expect(result.defenseForce).to.equal(ethers.parseUnits("10", 18));
    expect(result.stolenAmount).to.be.greaterThan(ethers.parseUnits("11.25", 18));
    expect(result.stolenAmount).to.be.lessThan(ethers.parseUnits("11.3", 18));
    expect(await token.balanceOf(attacker.address)).to.equal(balance + result.stolenAmount);
  });

  it("recalculates each avatar's attack force after CLY is transferred out of the wallet", async function () {
    const { attacker, owner, production, token, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("150", 18));

    await combat.connect(attacker).attack(2);
    const first = await combat.attacks(1);
    expect(first.attackForce).to.equal(ethers.parseUnits("40", 18));

    const transferAmount = ethers.parseUnits("25", 18);
    await token.connect(attacker).transfer(owner.address, transferAmount);
    expect(await token.freeBalanceOf(attacker.address)).to.equal(await token.balanceOf(attacker.address));

    await combat.connect(attacker).attack(5);
    const second = await combat.attacks(2);
    expect(second.attackForce).to.equal(ethers.parseUnits("30", 18));
    expect(first.attackForce).to.equal(ethers.parseUnits("40", 18));
    expect(await token.balanceOf(owner.address)).to.equal(transferAmount);
  });

  it("consumes one separate 25-point boost for each avatar attack", async function () {
    const { attacker, production, token, combat, consumables, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("150", 18));
    await consumables.mintAttackBoost(attacker.address, 2);

    await combat.connect(attacker).attackWithBoost(2);
    const first = await combat.attacks(1);
    expect(first.attackForce).to.equal(ethers.parseUnits("65", 18));
    expect(await consumables.attackBoostBalanceOf(attacker.address)).to.equal(1n);

    // The player owns two avatars, so the second boosted attack consumes a second item.
    await combat.connect(attacker).attackWithBoost(5);
    const second = await combat.attacks(2);
    expect(second.attackForce).to.be.greaterThan(ethers.parseUnits("65", 18));
    expect(await consumables.attackBoostBalanceOf(attacker.address)).to.equal(0n);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(2n);
  });

  it("blocks attacks during an active three-hour parcel shield without consuming an attempt", async function () {
    const { attacker, combat, consumables } = await fixture();
    await consumables.setShieldActive(2, true);
    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "ShieldActive");
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(0n);
  });

  it("allows different attackers to steal sequentially from the same unclaimed parcel in one global round", async function () {
    const { attacker, defender, secondAttacker, production, token, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("12800", 18));
    await mintEligibleFromProduction(production, token, secondAttacker.address, ethers.parseUnits("6400", 18));

    await combat.connect(attacker).attack(2);
    const afterFirst = await production.pendingProductionOf(2);
    expect(afterFirst).to.be.greaterThan(ethers.parseUnits("16.5", 18));
    expect(afterFirst).to.be.lessThan(ethers.parseUnits("16.6", 18));

    const secondTx = await combat.connect(secondAttacker).attack(2);
    await expect(secondTx).to.emit(combat, "AttackResolved");
    const secondResult = await combat.attacks(2);
    expect(secondResult.productionAvailable).to.be.greaterThanOrEqual(afterFirst);
    expect(secondResult.productionAvailable).to.be.lessThan(afterFirst + ethers.parseUnits("0.01", 18));
    expect(secondResult.attackForce).to.equal(ethers.parseUnits("100", 18));
    expect(secondResult.defenseForce).to.equal(ethers.parseUnits("10", 18));
    expect(secondResult.stolenAmount).to.be.greaterThan(ethers.parseUnits("7.425", 18));
    expect(secondResult.stolenAmount).to.be.lessThan(ethers.parseUnits("7.5", 18));
    expect(await production.pendingProductionOf(2)).to.equal(secondResult.productionAvailable - secondResult.stolenAmount);

    await production.connect(defender).claimProduction();
    expect(await token.eligibleBalanceOf(defender.address)).to.be.greaterThan(ethers.parseUnits("39.075", 18));
    expect(await token.eligibleBalanceOf(defender.address)).to.be.lessThan(ethers.parseUnits("39.2", 18));
  });

  it("uses the parcel's live pending production at attack execution after the attacker waits", async function () {
    const { attacker, production, token, combat, start } = await fixture();
    const stalePreview = (await production.pendingProduction(2))[1];
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("6400", 18));
    await moveTo(start + 5 * 60);
    const refreshedPreview = (await production.pendingProduction(2))[1];
    expect(refreshedPreview).to.be.greaterThan(stalePreview);

    await combat.connect(attacker).attack(2);
    const result = await combat.attacks(1);
    expect(result.productionAvailable).to.be.greaterThan(stalePreview);
    expect(result.productionAvailable).to.be.greaterThanOrEqual(refreshedPreview);
    expect(result.stolenAmount).to.be.greaterThan(0n);
    expect(await token.productionScoreOf(attacker.address)).to.equal(ethers.parseUnits("6400", 18));
    expect(await token.theftScoreOf(attacker.address)).to.equal(result.stolenAmount);
    expect(await token.validTheftCountOf(attacker.address)).to.equal(1n);
    expect(await token.lastScoreAccruedAt(attacker.address)).to.be.greaterThan(BigInt(start + 5 * 60));
  });

  it("records a zero-loot attack when the defender claim executes first in the same block timestamp", async function () {
    const { attacker, defender, production, token, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("6400", 18));

    await ethers.provider.send("evm_setAutomine", [false]);
    let claimTx;
    let attackTx;
    try {
      claimTx = await production.connect(defender).claimProduction();
      attackTx = await combat.connect(attacker).attack(2);
      await ethers.provider.send("evm_mine", []);
    } finally {
      await ethers.provider.send("evm_setAutomine", [true]);
    }
    await claimTx.wait();
    await attackTx.wait();

    const defenderBalance = await token.balanceOf(defender.address);
    const result = await combat.attacks(1);
    expect(result.productionAvailable).to.equal(0n);
    expect(result.stolenAmount).to.equal(0n);
    expect(await token.theftScoreOf(attacker.address)).to.equal(0n);
    expect(await token.validTheftCountOf(attacker.address)).to.equal(0n);
    expect(await token.balanceOf(defender.address)).to.equal(defenderBalance);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1n);
  });

  it("allows an avatar owner without a parcel to attack if they have CLY, but does not grant ranking eligibility", async function () {
    const { noAvatar, secondAttacker, defender, avatarMinter, production, token, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await mintEligibleFromProduction(production, token, secondAttacker.address, ethers.parseUnits("6400", 18));
    await expect(combat.connect(noAvatar).attack(2))
      .to.be.revertedWithCustomError(combat, "AttackerNeedsAvatar");
    await avatarMinter.mint(noAvatar.address, 5);
    await mintEligibleFromProduction(production, token, noAvatar.address, ethers.parseUnits("6400", 18));
    await expect(combat.connect(noAvatar).attack(2)).to.emit(combat, "AttackResolved");
    expect(await token.eligibleBalanceOf(noAvatar.address)).to.be.greaterThan(0n);
    // Ranking eligibility is separately filtered by landCountOf in the indexer and prize vault.
    const nft = await ethers.getContractAt("SeasonalLandNFT", await production.landNFT());
    expect(await nft.landCountOf(noAvatar.address)).to.equal(0n);
  });

  it("limits one player to one attack per target and to one attack per avatar in each global six-hour round", async function () {
    const { attacker, production, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await combat.connect(attacker).attack(2);
    await expect(combat.connect(attacker).attack(2))
      .to.be.revertedWithCustomError(combat, "TargetAlreadyAttackedThisWindow");
    await combat.connect(attacker).attack(5);
    await expect(combat.connect(attacker).attack(3))
      .to.be.revertedWithCustomError(combat, "AttackLimitReached");
  });

  it("renews attacks at the global six-hour boundary and discards unused attempts", async function () {
    const { attacker, production, combat, start } = await fixture();
    await moveTo(start + 3 * 3600);
    await production.connect(attacker).claimProduction();
    await combat.connect(attacker).attack(2);
    const window = await combat.currentAttackWindow(attacker.address);
    const nextBoundary = Number((window + 1n) * 6n * 3600n - 5n * 3600n);
    await moveTo(nextBoundary);
    expect(await combat.currentAttackWindow(attacker.address)).to.equal(window + 1n);
    await combat.connect(attacker).attack(2);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1n);
  });

  it("keeps combat active in total war while disabling all production claims", async function () {
    const { attacker, production, combat, manager, token, start } = await fixture();
    await moveTo(start + 2 * 24 * 3600);
    expect(await manager.currentSeasonPhase(1)).to.equal(3n);
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("6400", 18));
    await expect(production.connect(attacker).claimProduction())
      .to.be.revertedWithCustomError(production, "ClaimsPausedDuringTotalWar");
    await expect(combat.connect(attacker).attack(2)).to.emit(combat, "AttackResolved");
  });

  it("can attack against production accrued over a few live seconds without a complete hour", async function () {
    const { attacker, production, combat, token, start } = await fixture();
    await moveTo(start + 1);
    await mintEligibleFromProduction(production, token, attacker.address, ethers.parseUnits("6400", 18));
    const preview = (await production.pendingProduction(2))[1];
    await expect(combat.connect(attacker).attack(2)).to.emit(combat, "AttackResolved");
    const result = await combat.attacks(1);
    expect(result.productionAvailable).to.be.greaterThanOrEqual(preview);
    expect(result.productionAvailable).to.be.greaterThan(0n);
    expect(result.productionAvailable).to.be.lessThan(ethers.parseUnits("0.1", 18));
    expect(result.stolenAmount).to.be.greaterThan(0n);
    expect(await combat.attacksUsedInWindow(attacker.address)).to.equal(1n);
  });

});
