const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ObjectiveEngine", function () {
  async function fixture() {
    const [owner, playerA, playerB, combatOperator] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 4 * 24 * 60 * 60;
    await manager.createSeason("Objective Season", "OBJ", start);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    await land.setSeasonClock(await manager.getAddress());
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    for (let id = 1; id <= 10; id++) await minter.mint(playerA.address, id);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("1"));
    await manager.setSeasonModule(1, await production.getAddress(), true, false);
    await manager.setSeasonBurner(1, await production.getAddress(), true);

    const Shield = await ethers.getContractFactory("ShieldEngine");
    const shield = await Shield.deploy(owner.address, await land.getAddress(), await manager.getAddress(), 1);
    const Boost = await ethers.getContractFactory("AttackBoostEngine");
    const boost = await Boost.deploy(owner.address, await manager.getAddress());

    const Objective = await ethers.getContractFactory("ObjectiveEngine");
    const objective = await Objective.deploy(
      owner.address, await land.getAddress(), await manager.getAddress(),
      await production.getAddress(), await shield.getAddress(), await boost.getAddress(), 1
    );

    await production.setObjectiveEngine(await objective.getAddress());
    await objective.setCombatEngine(combatOperator.address);
    await shield.setRewardModule(await objective.getAddress(), true);
    await boost.setRewardModule(await objective.getAddress(), true);
    await land.setRewardEngine(1, await objective.getAddress());
    await manager.setSeasonModule(1, owner.address, true, false);

    return { owner, playerA, playerB, combatOperator, manager, token, land, production, shield, boost, objective, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("delivers the six approved rewards once, including a level-two special parcel without an extra bonus", async function () {
    const { owner, playerA, playerB, combatOperator, manager, token, land, production, shield, boost, objective, start } = await fixture();
    await moveTo(start + 3600);
    expect(await land.rewardReserveRemaining(1)).to.equal(1500);
    await token.mintEligible(playerA.address, ethers.parseEther("1000"));

    await production.connect(playerA).chooseSpecializationAndUpgrade(1, 0);
    await production.connect(playerA).upgradeLand(1);
    expect(await objective.canClaimObjective(playerA.address, 2)).to.equal(true);

    await objective.connect(playerA).claimObjective(1, 0);
    await expect(objective.connect(playerA).claimObjective(1, 0))
      .to.be.revertedWithCustomError(objective, "AlreadyClaimed");

    await objective.connect(playerA).claimObjective(2, 0);
    for (let i = 0; i < 5; i++) {
      await objective.connect(combatOperator).recordCombatResult(playerA.address, playerB.address, true);
      await objective.connect(combatOperator).recordCombatResult(playerB.address, playerA.address, false);
    }
    await objective.connect(playerA).claimObjective(3, 0);
    await objective.connect(playerA).claimObjective(4, 0);
    await objective.connect(playerA).claimObjective(5, 0);

    await production.connect(playerA).upgradeLand(1);
    await production.connect(playerA).upgradeLand(1);
    expect(await objective.canClaimObjective(playerA.address, 6)).to.equal(true);
    const rewardTokenId = await land.tokenIdForSeason(1, 11);
    await objective.connect(playerA).claimObjective(6, 2);

    const rewardLandId = await land.localLandId(rewardTokenId);
    expect(await land.ownerOf(rewardTokenId)).to.equal(playerA.address);
    expect(await land.seasonOfLand(rewardTokenId)).to.equal(1);
    expect(await production.levelOf(rewardTokenId)).to.equal(2);
    expect(await production.specializationOf(rewardTokenId)).to.equal(2);
    expect(await production.defenseBonusBpsOf(rewardTokenId)).to.equal(250);
    expect(await land.rewardReserveRemaining(1)).to.equal(1499);

    expect(await shield.shieldCredits(playerA.address)).to.equal(9);
    expect(await boost.boosterItems(playerA.address)).to.equal(4);
    for (let id = 1; id <= 6; id++) {
      expect(await objective.objectiveClaimed(playerA.address, id)).to.equal(true);
    }
  });
});
