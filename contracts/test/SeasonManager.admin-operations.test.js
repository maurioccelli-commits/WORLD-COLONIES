const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonManager modular operations", function () {
  async function fixture() {
    const [owner, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Modular season", "MOD", now + 1000);
    const season = await manager.seasons(1);
    return { owner, outsider, manager, season };
  }
  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }
  it("keeps both sales disabled until their separate explicit openings", async function () {
    const { manager, season } = await fixture();
    expect(await manager.getModuleState(1, 0)).to.equal(2n);
    expect(await manager.getModuleState(1, 1)).to.equal(2n);
    await manager.openLandSales(1);
    expect(await manager.activeLandSalesSeason()).to.equal(1n);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(false);
    await moveTo(Number(season.startTime));
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);
    expect(await manager.isAvatarSalesWindowOpen(1)).to.equal(false);
  });
  it("does not auto-open avatar sales at the start of phase two and requires owner action", async function () {
    const { owner, manager, season } = await fixture();
    await manager.openLandSales(1);
    await moveTo(Number(season.startTime) + 5 * 24 * 60 * 60);
    expect(await manager.activeAvatarSalesSeason()).to.equal(0n);
    expect(await manager.isAvatarSalesWindowOpen(1)).to.equal(false);
    await expect(manager.openAvatarSales(1)).to.emit(manager, "AvatarSalesOpened").withArgs(1, owner.address);
    expect(await manager.isAvatarSalesWindowOpen(1)).to.equal(true);
  });
  it("pauses and resumes one module without affecting another", async function () {
    const { manager } = await fixture();
    await manager.setModuleState(1, 3, 1, ethers.id("combat maintenance"));
    expect(await manager.isModuleOperational(1, 3)).to.equal(false);
    expect(await manager.isModuleOperational(1, 2)).to.equal(true);
    await manager.setModuleState(1, 3, 0, ethers.id("combat recovered"));
    expect(await manager.isModuleOperational(1, 3)).to.equal(true);
  });
  it("global emergency pause preserves each module's individual state", async function () {
    const { manager } = await fixture();
    await manager.setModuleState(1, 4, 1, ethers.id("upgrade incident"));
    await manager.setEmergencyPause(true, ethers.id("global incident"));
    expect(await manager.isModuleOperational(1, 2)).to.equal(false);
    await manager.setEmergencyPause(false, ethers.id("global recovery"));
    expect(await manager.isModuleOperational(1, 2)).to.equal(true);
    expect(await manager.isModuleOperational(1, 4)).to.equal(false);
  });
  it("restricts module controls and explicit sale openings to the owner", async function () {
    const { outsider, manager } = await fixture();
    await expect(manager.connect(outsider).setEmergencyPause(true, ethers.ZeroHash))
      .to.be.revertedWithCustomError(manager, "OwnableUnauthorizedAccount");
    await expect(manager.connect(outsider).openLandSales(1))
      .to.be.revertedWithCustomError(manager, "OwnableUnauthorizedAccount");
  });
  it("does not allow generic activation to bypass explicit sale opening", async function () {
    const { manager } = await fixture();
    await expect(manager.setModuleState(1, 0, 0, ethers.ZeroHash))
      .to.be.revertedWithCustomError(manager, "UseExplicitSaleOpening");
  });
  it("treats COMPLETED as terminal, including through explicit sale-opening functions", async function () {
    const { manager } = await fixture();
    await manager.setModuleState(1, 3, 3, ethers.id("combat completed"));
    await expect(manager.setModuleState(1, 3, 0, ethers.id("try to reopen combat")))
      .to.be.revertedWithCustomError(manager, "InvalidModuleState");
    await manager.setModuleState(1, 0, 3, ethers.id("land sales completed"));
    await expect(manager.openLandSales(1))
      .to.be.revertedWithCustomError(manager, "InvalidModuleState");
  });
});
