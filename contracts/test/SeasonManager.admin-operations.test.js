const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonManager modular operations", function () {
  async function fixture() {
    const [owner, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Modular season", "MOD", now + 5 * 24 * 60 * 60, 15);
    await manager.setSeasonPrices(1, 1, 1, 1, 1);
    await manager.setSeasonLandPresaleDuration(1, 3 * 24 * 60 * 60);
    const LiquidityStatus = await ethers.getContractFactory("MockSeasonLiquiditySeedStatus");
    const liquidityStatus = await LiquidityStatus.deploy(await manager.getAddress(), 1);
    await manager.setSeasonLiquidityManager(1, await liquidityStatus.getAddress());
    await liquidityStatus.setPoolSeeded(true);
    const season = await manager.seasons(1);
    const Avatar = await ethers.getContractFactory("CombatAvatarNFT");
    const avatar = await Avatar.deploy(owner.address);
    await avatar.configureSeasonIdentity(1);
    await manager.setSeasonAvatarNFT(1, await avatar.getAddress());
    return { owner, outsider, manager, season, avatar };
  }
  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }
  it("keeps land sales disabled while avatar sales are configured to auto-open in phase two", async function () {
    const { manager, season } = await fixture();
    expect(await manager.getModuleState(1, 0)).to.equal(2n);
    expect(await manager.getModuleState(1, 1)).to.equal(0n);
    await manager.openLandSales(1);
    expect(await manager.activeLandSalesSeason()).to.equal(1n);
    await moveTo(Number(season.startTime) - 3 * 24 * 60 * 60);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);
    await moveTo(Number(season.startTime));
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);
    expect(await manager.isAvatarSalesWindowOpen(1)).to.equal(false);
  });
  it("opens avatar sales automatically at phase two and lets the administrator pause and resume the module", async function () {
    const { manager, season } = await fixture();
    expect(await manager.activeAvatarSalesSeason()).to.equal(0n);
    await moveTo(Number(season.startTime) + 5 * 24 * 60 * 60);
    expect(await manager.activeAvatarSalesSeason()).to.equal(1n);
    expect(await manager.isAvatarSalesWindowOpen(1)).to.equal(true);
    await manager.setModuleState(1, 1, 1, ethers.id("avatar sale pause"));
    expect(await manager.isAvatarSalesWindowOpen(1)).to.equal(false);
    await manager.setModuleState(1, 1, 0, ethers.id("avatar sale resume"));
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
  it("restricts administrative controls while allowing safe permissionless parcel sale activation", async function () {
    const { outsider, manager } = await fixture();
    await expect(manager.connect(outsider).setEmergencyPause(true, ethers.ZeroHash))
      .to.be.revertedWithCustomError(manager, "OwnableUnauthorizedAccount");
    await manager.connect(outsider).openLandSales(1);
    expect(await manager.activeLandSalesSeason()).to.equal(1n);
    await expect(manager.connect(outsider).setModuleState(1, 1, 1, ethers.ZeroHash))
      .to.be.revertedWithCustomError(manager, "OwnableUnauthorizedAccount");
  });
  it("does not let a permissionless keeper override an administrator sales pause", async function () {
    const { manager, outsider } = await fixture();
    await manager.setModuleState(1, 0, 1, ethers.id("pause parcel sales"));
    await expect(manager.connect(outsider).openLandSales(1))
      .to.be.revertedWithCustomError(manager, "InvalidModuleState");
    await manager.openLandSales(1);
    expect(await manager.activeLandSalesSeason()).to.equal(1n);
  });
  it("keeps parcel sale activation explicit while allowing avatar module resume", async function () {
    const { manager } = await fixture();
    await expect(manager.setModuleState(1, 0, 0, ethers.ZeroHash))
      .to.be.revertedWithCustomError(manager, "UseExplicitSaleOpening");
    await manager.setModuleState(1, 1, 1, ethers.id("pause avatar sale"));
    await manager.setModuleState(1, 1, 0, ethers.id("resume avatar sale"));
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
