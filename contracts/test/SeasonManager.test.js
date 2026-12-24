const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonManager and SeasonToken", function () {
  async function deployFixture() {
    const [owner, producer, combat, playerA, playerB, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    const tx = await manager.createSeason("World Colonies Season 1", "WCS1", start);
    const receipt = await tx.wait();
    const event = receipt.logs.map(log => {
      try { return manager.interface.parseLog(log); } catch { return null; }
    }).find(parsed => parsed && parsed.name === "SeasonCreated");
    const token = await ethers.getContractAt("SeasonToken", event.args.token);
    await manager.setSeasonModule(1, producer.address, true, false);
    await manager.setSeasonModule(1, combat.address, false, true);
    return { owner, producer, combat, playerA, playerB, outsider, manager, token, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("creates a unique token and fixes a 15-day immutable season window", async function () {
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
      .to.be.revertedWithCustomError(manager, "SeasonOverlap");
    const latest = (await ethers.provider.getBlock("latest")).timestamp;
    await expect(manager.createSeason("Now", "NOW", latest))
      .to.be.revertedWithCustomError(manager, "InvalidStartTime");
    const past = latest - 1;
    await expect(manager.createSeason("Past", "PST", past))
      .to.be.revertedWithCustomError(manager, "InvalidStartTime");
  });

  it("routes sale proceeds to the current season, then the next scheduled season", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 100);
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", first.endTime);

    expect(await manager.nextSeasonForSale()).to.equal(1);
    await moveTo(Number(first.endTime));
    expect(await manager.nextSeasonForSale()).to.equal(2);

    const second = await manager.seasons(2);
    await moveTo(Number(second.endTime));
    expect(await manager.nextSeasonForSale()).to.equal(0);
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

  it("moves eligibility without minting when combat succeeds", async function () {
    const { producer, combat, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    const supplyBefore = await token.totalSupply();
    await token.connect(combat).moveEligible(playerA.address, playerB.address, 25);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(75);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(25);
    expect(await token.balanceOf(playerA.address)).to.equal(75);
    expect(await token.balanceOf(playerB.address)).to.equal(25);
    expect(await token.totalSupply()).to.equal(supplyBefore);
  });

  it("conserves total supply and total eligibility across ordinary transfers and authorized combat moves", async function () {
    const { producer, combat, playerA, playerB, outsider, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 1000);
    const supplyBefore = await token.totalSupply();
    const eligibleBefore =
      await token.eligibleBalanceOf(playerA.address)
      + await token.eligibleBalanceOf(playerB.address)
      + await token.eligibleBalanceOf(outsider.address);

    await token.connect(playerA).transfer(playerB.address, 250);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(750);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);

    await token.connect(combat).moveEligible(playerA.address, playerB.address, 100);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(650);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(100);

    const eligibleAfter =
      await token.eligibleBalanceOf(playerA.address)
      + await token.eligibleBalanceOf(playerB.address)
      + await token.eligibleBalanceOf(outsider.address);
    expect(await token.totalSupply()).to.equal(supplyBefore);
    expect(eligibleAfter).to.equal(eligibleBefore - 250n);
    expect(await token.balanceOf(playerA.address) + await token.balanceOf(playerB.address))
      .to.equal(supplyBefore);
  });

  it("prevents transfers of locked eligible tokens and preserves eligibility through unlock", async function () {
    const { producer, combat, playerA, playerB, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    await token.connect(combat).lockEligible(playerA.address, 60);

    await expect(token.connect(playerA).transfer(playerB.address, 41))
      .to.be.revertedWithCustomError(token, "LockedTokens");
    await token.connect(playerA).transfer(playerB.address, 40);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(60);

    await token.connect(combat).unlockEligible(playerA.address, 60);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(60);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(0);
  });

  it("moves locked eligibility without minting and releases only the remaining lock", async function () {
    const { producer, combat, playerA, playerB, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    const supplyBefore = await token.totalSupply();
    await token.connect(combat).lockEligible(playerA.address, 80);
    await token.connect(combat).moveLockedEligible(playerA.address, playerB.address, 30);

    expect(await token.totalSupply()).to.equal(supplyBefore);
    expect(await token.balanceOf(playerA.address)).to.equal(70);
    expect(await token.balanceOf(playerB.address)).to.equal(30);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(70);
    expect(await token.eligibleBalanceOf(playerB.address)).to.equal(30);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(50);

    await token.connect(combat).unlockEligible(playerA.address, 50);
    expect(await token.lockedEligibleOf(playerA.address)).to.equal(0);
    expect(await token.eligibleBalanceOf(playerA.address) + await token.eligibleBalanceOf(playerB.address))
      .to.equal(supplyBefore);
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

  it("blocks production minting and combat eligibility movement after season end", async function () {
    const { producer, combat, playerA, playerB, manager, token, start } = await deployFixture();
    await moveTo(start);
    await token.connect(producer).mintEligible(playerA.address, 100);
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime));
    await expect(token.connect(producer).mintEligible(playerA.address, 1))
      .to.be.revertedWithCustomError(token, "SeasonNotActive");
    await expect(token.connect(combat).moveEligible(playerA.address, playerB.address, 1))
      .to.be.revertedWithCustomError(token, "SeasonNotActive");
  });
});


  it("creates a distinct ERC-20 token for every season and supports approved variable durations", async function () {
    const [owner] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start1 = now + 100;
    const oneDay = 24 * 60 * 60;
    const create = manager["createSeason(string,string,uint64,uint64)"];
    await create("Short Season", "SHORT", start1, oneDay);
    const first = await manager.seasons(1);
    expect(first.endTime - first.startTime).to.equal(BigInt(oneDay));

    await create("Long Season", "LONG", first.endTime, 90 * oneDay);
    const second = await manager.seasons(2);
    expect(first.token).not.to.equal(second.token);
    expect(second.endTime - second.startTime).to.equal(BigInt(90 * oneDay));
    expect(await manager.seasonCount()).to.equal(2);

    await expect(create("Too Short", "BAD", second.endTime, oneDay - 1))
      .to.be.revertedWithCustomError(manager, "InvalidSeasonDuration");
    await expect(create("Too Long", "BAD2", second.endTime, 90 * oneDay + 1))
      .to.be.revertedWithCustomError(manager, "InvalidSeasonDuration");
  });
