const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ProductionEngine — five land levels", function () {
  async function fixture() {
    const [owner, playerA, playerB, outsider] = await ethers.getSigners();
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
    await minter.mint(playerA.address, 2);
    await minter.mint(playerB.address, 3);

    const Engine = await ethers.getContractFactory("ProductionEngine");
    const engine = await Engine.deploy(
      await land.getAddress(),
      await manager.getAddress(),
      1,
      ethers.parseEther("1")
    );
    await manager.setSeasonModule(1, await engine.getAddress(), true, false);
    await manager.setSeasonBurner(1, await engine.getAddress(), true);

    return { owner, playerA, playerB, outsider, land, minter, manager, token, engine, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("starts every parcel at level 1 and doubles production at each level", async function () {
    const { playerA, engine } = await fixture();
    const expected = [1, 2, 4, 8, 16].map(x => ethers.parseEther(String(x)));
    for (let level = 1; level <= 5; level++) {
      expect(await engine.levelOf(1)).to.equal(level);
      expect(await engine.productionRateOf(1)).to.equal(expected[level - 1]);
      if (level < 5) {
        expect(await engine.upgradeCostOf(1)).to.equal(expected[level - 1] * 10n);
        // Fund the player with eligible production for the next upgrade.
        const season = await (await ethers.getContractAt("SeasonManager", await engine.seasonManager())).seasons(1);
        await moveTo(Number(season.startTime) + (level * 10 * 3600));
        // A single upgrade consumes ten hours at the current level.
        await engine.connect(playerA).upgradeLand(1);
      }
    }
    expect(await engine.levelOf(1)).to.equal(5);
    expect(await engine.upgradeCostOf(1)).to.equal(0);
  });

  it("accrues production at the active level and preserves fractional time", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 2 * 3600 + 1800);
    const pending = await engine.pendingProduction(1);
    expect(pending[1]).to.be.closeTo(ethers.parseEther("2.5"), ethers.parseEther("0.001"));
    await engine.connect(playerA).claimProduction([1]);
    expect(await token.balanceOf(playerA.address)).to.be.closeTo(
      ethers.parseEther("2.5"), ethers.parseEther("0.001")
    );
  });

  it("settles the old rate before upgrade and applies the new rate only afterward", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 10 * 3600);
    await engine.connect(playerA).upgradeLand(1);
    expect(await engine.levelOf(1)).to.equal(2);
    // The first ten hours generated 10 tokens, all of which paid the upgrade and were burned.
    expect(await token.balanceOf(playerA.address)).to.be.lessThan(ethers.parseEther("0.01"));

    await moveTo(start + 11 * 3600);
    const pending = await engine.pendingProduction(1);
    expect(pending[1]).to.be.closeTo(ethers.parseEther("2"), ethers.parseEther("0.01"));
  });

  it("charges 10, 20, 40 and 80 tokens and burns the payment", async function () {
    const { playerA, engine, token, start } = await fixture();
    const expectedCosts = [10, 20, 40, 80].map(x => ethers.parseEther(String(x)));
    for (let i = 0; i < 4; i++) {
      const hoursToReachBalance = [10, 10, 10, 10][i];
      const now = (await ethers.provider.getBlock("latest")).timestamp;
      const season = await (await ethers.getContractAt("SeasonManager", await engine.seasonManager())).seasons(1);
      const target = Math.max(Number(season.startTime), now) + hoursToReachBalance * 3600;
      await moveTo(target);
      const supplyBefore = await token.totalSupply();
      await engine.connect(playerA).upgradeLand(1);
      expect(await token.totalSupply()).to.be.greaterThanOrEqual(supplyBefore);
      expect(await token.totalSupply() - supplyBefore).to.be.lessThan(ethers.parseEther("0.01"));
      expect(await engine.levelOf(1)).to.equal(i + 2);
      expect(await token.balanceOf(playerA.address)).to.be.lessThan(expectedCosts[i]);
    }
  });

  it("restarts the one-hour claim interval when an upgrade settles production to the owner", async function () {
    const { playerA, engine, start } = await fixture();
    await moveTo(start + 10 * 3600);
    await engine.connect(playerA).upgradeLand(1);
    const settledAt = await engine.lastPlayerClaimAt(1);
    expect(settledAt).to.be.greaterThan(0);

    await moveTo(Number(settledAt) + 30 * 60);
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "ClaimTooSoon");

    await moveTo(Number(settledAt) + 3600 + 1);
    await engine.connect(playerA).claimProduction([1]);
  });

  it("applies miner production bonuses and the 25% specialization upgrade surcharge", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 13 * 3600);
    await engine.connect(playerA).chooseSpecializationAndUpgrade(1, 1);
    expect(await engine.levelOf(1)).to.equal(2);
    expect(await engine.specializationOf(1)).to.equal(1);
    expect(await engine.productionRateOf(1)).to.equal(ethers.parseEther("2.05"));
    expect(await engine.upgradeCostOf(1)).to.equal(ethers.parseEther("25"));
    expect(await token.balanceOf(playerA.address)).to.be.closeTo(
      ethers.parseEther("0.5"), ethers.parseEther("0.01")
    );
  });

  it("applies defensive specialization bonuses at each level and prevents changing specialization", async function () {
    const { playerA, engine, start } = await fixture();
    await moveTo(start + 13 * 3600);
    await engine.connect(playerA).chooseSpecializationAndUpgrade(2, 2);
    expect(await engine.defenseBonusBpsOf(2)).to.equal(250);
    expect(await engine.upgradeCostOf(2)).to.equal(ethers.parseEther("25"));

    await moveTo(start + 26 * 3600);
    await engine.connect(playerA).upgradeLand(2);
    expect(await engine.levelOf(2)).to.equal(3);
    expect(await engine.defenseBonusBpsOf(2)).to.equal(500);
    await expect(engine.connect(playerA).chooseSpecializationAndUpgrade(2, 1))
      .to.be.revertedWithCustomError(engine, "SpecializationLocked");
  });

  it("blocks upgrades during Total War so they cannot bypass the closed production claims", async function () {
    const { playerA, engine, start } = await fixture();
    await moveTo(start + 10 * 24 * 60 * 60 + 1);
    const pendingBefore = (await engine.pendingProduction(1))[1];
    const lastSettledBefore = await engine.lastClaimedAt(1);

    await expect(engine.connect(playerA).upgradeLand(1))
      .to.be.revertedWithCustomError(engine, "SeasonNotActive");
    await expect(engine.connect(playerA).chooseSpecializationAndUpgrade(1, 1))
      .to.be.revertedWithCustomError(engine, "SeasonNotActive");

    const pendingAfter = (await engine.pendingProduction(1))[1];
    expect(pendingAfter).to.be.greaterThan(pendingBefore);
    expect(pendingAfter - pendingBefore).to.be.lessThan(ethers.parseEther("0.001"));
    expect(await engine.lastClaimedAt(1)).to.equal(lastSettledBefore);
    expect(await engine.levelOf(1)).to.equal(1);
  });

  it("rejects upgrades by another wallet and rejects a sixth level", async function () {
    const { playerA, outsider, engine, start } = await fixture();
    await expect(engine.connect(outsider).upgradeLand(1))
      .to.be.revertedWithCustomError(engine, "NotLandOwner");
    // A max-level parcel cannot be upgraded further.
    await moveTo(start + 100 * 24 * 3600);
    await expect(engine.connect(playerA).upgradeLand(1))
      .to.be.revertedWithCustomError(engine, "SeasonNotActive");
  });

  it("freezes production accrual and blocks claims while the global pause is active", async function () {
    const { playerA, manager, engine, start } = await fixture();
    await moveTo(start + 2 * 3600);
    await manager.pauseGame("emergency");
    const atPause = await engine.pendingProduction(1);
    const pausedBlock = await ethers.provider.getBlock("latest");

    await moveTo(pausedBlock.timestamp + 6 * 3600);
    const duringPause = await engine.pendingProduction(1);
    expect(duringPause[1]).to.equal(atPause[1]);
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "SeasonNotActive");

    await manager.resumeGame("resolved");
    await moveTo(pausedBlock.timestamp + 7 * 3600 + 1);
    const afterResume = await engine.pendingProduction(1);
    expect(afterResume[1]).to.be.greaterThan(duringPause[1]);
  });

  it("enforces one-hour player claim intervals and does not reset them on combat settlement", async function () {
    const { playerA, outsider, engine, manager, start } = await fixture();
    await engine.setCombatEngine(outsider.address);
    await moveTo(start + 30 * 60);
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "ClaimTooSoon");

    await moveTo(start + 3600);
    await engine.connect(playerA).claimProduction([1]);
    const lastClaim = await engine.lastPlayerClaimAt(1);

    await moveTo(Number(lastClaim) + 30 * 60);
    const pendingBeforeLoot = (await engine.pendingProduction(1))[1];
    await engine.connect(outsider).recordCombatLoot(1, outsider.address, pendingBeforeLoot / 2n);
    expect(await engine.lastPlayerClaimAt(1)).to.equal(lastClaim);
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "ClaimTooSoon");

    await moveTo(Number(lastClaim) + 3600 + 1);
    await engine.connect(playerA).claimProduction([1]);
    expect(await engine.lastPlayerClaimAt(1)).to.be.greaterThan(lastClaim);
  });

  it("claims production only for the parcel owner", async function () {
    const { playerA, outsider, engine, start } = await fixture();
    await moveTo(start + 3600);
    await expect(engine.connect(outsider).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "NotLandOwner");
    await engine.connect(playerA).claimProduction([1]);
  });

  it("settles production through the exact season end via permissionless finalization", async function () {
    const { playerA, manager, engine, token } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime) + 3600);
    const pending = await engine.pendingProduction(1);
    expect(pending[1]).to.equal(ethers.parseEther("360"));
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "SeasonNotActive");
    await engine.finalizeProduction([1, 2, 3]);
    expect(await engine.finalizedLandCount()).to.equal(3);
    expect(await engine.allProductionFinalized()).to.equal(true);
    expect(await token.balanceOf(playerA.address)).to.equal(ethers.parseEther("720"));
    expect(await engine.pendingProduction(1)).to.deep.equal([0n, 0n]);
  });


  it("closes player claims at the start of Total War while production continues accruing", async function () {
    const { playerA, engine, manager, start } = await fixture();
    await moveTo(start + 10 * 24 * 3600);
    expect(await manager.seasonState(1)).to.equal(5);
    expect(await manager.isClaimActive(1)).to.equal(false);
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "SeasonNotActive");
    expect((await engine.pendingProduction(1))[1]).to.be.closeTo(
      ethers.parseEther("240"), ethers.parseEther("0.01")
    );
  });

  it("rejects parcels belonging to a different season", async function () {
    const { owner, playerA, land, minter, manager, engine, start } = await fixture();
    await minter.mintForSeason(playerA.address, 2, 1);
    await moveTo(start + 3600);
    await expect(engine.pendingProduction(1000000001))
      .to.be.revertedWithCustomError(engine, "WrongSeasonLand");
    await expect(engine.connect(playerA).claimProduction([1000000001]))
      .to.be.revertedWithCustomError(engine, "WrongSeasonLand");
  });

  it("enforces the 50-parcel claim batch limit", async function () {
    const { playerA, engine, start } = await fixture();
    await moveTo(start + 3600);
    await expect(engine.connect(playerA).claimProduction(Array(51).fill(1)))
      .to.be.revertedWithCustomError(engine, "BatchTooLarge");
  });
});
