const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ProductionEngine", function () {
  async function fixture() {
    const [owner, playerA, playerB, outsider] = await ethers.getSigners();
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
    await minter.mint(playerA.address, 1);
    await minter.mint(playerA.address, 2);
    await minter.mint(playerB.address, 3);

    const Engine = await ethers.getContractFactory("ProductionEngine");
    const engine = await Engine.deploy(await land.getAddress(), await manager.getAddress(), 1, 10);
    await manager.setSeasonModule(1, await engine.getAddress(), true, false);

    return { owner, playerA, playerB, outsider, land, manager, token, engine, start };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("accrues complete hours and preserves fractional remainder", async function () {
    const { playerA, engine, token, start } = await fixture();
    await moveTo(start + 2 * 3600 + 1800);
    await engine.connect(playerA).claimProduction([1]);
    expect(await token.balanceOf(playerA.address)).to.equal(20);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(20);
    expect(await engine.lastClaimedAt(1)).to.equal(BigInt(start + 2 * 3600));
  });

  it("claims multiple parcels independently and rejects another wallet", async function () {
    const { playerA, playerB, outsider, engine, token, start } = await fixture();
    await moveTo(start + 3600);
    await expect(engine.connect(outsider).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "NotLandOwner");
    await engine.connect(playerA).claimProduction([1, 2]);
    expect(await token.balanceOf(playerA.address)).to.equal(20);
    await expect(engine.connect(playerB).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "NotLandOwner");
  });

  it("does not allow a second claim of the same hour", async function () {
    const { playerA, engine, start } = await fixture();
    await moveTo(start + 3600);
    await engine.connect(playerA).claimProduction([1]);
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "NothingToClaim");
  });

  it("settles all complete production through season end, even when claimed later", async function () {
    const { playerA, manager, engine, token } = await fixture();
    const season = await manager.seasons(1);
    await moveTo(Number(season.endTime) + 3600);
    expect(await engine.pendingProduction(1)).to.deep.equal([360n, 3600n]);
    await engine.connect(playerA).claimProduction([1]);
    expect(await token.balanceOf(playerA.address)).to.equal(3600);
    expect(await token.eligibleBalanceOf(playerA.address)).to.equal(3600);
    expect(await engine.pendingProduction(1)).to.deep.equal([0n, 0n]);
  });

  it("does not allow claims before season start", async function () {
    const { playerA, engine } = await fixture();
    await expect(engine.connect(playerA).claimProduction([1]))
      .to.be.revertedWithCustomError(engine, "NothingToClaim");
  });

  it("enforces batch limits", async function () {
    const { playerA, engine } = await fixture();
    await expect(engine.connect(playerA).claimProduction(Array(51).fill(1)))
      .to.be.revertedWithCustomError(engine, "BatchTooLarge");
  });
});
