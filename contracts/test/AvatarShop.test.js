const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("AvatarShop", function () {
  async function fixture() {
    const [owner, player, combat, revenue] = await ethers.getSigners();
    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Avatar Test", "AVT", now + 4 * 24 * 60 * 60);
    const Shop = await ethers.getContractFactory("AvatarShop");
    const shop = await Shop.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await shop.setAvatarPrice(ethers.parseUnits("2", 18));
    await shop.setRevenueRecipient(revenue.address);
    await shop.setCombatEngine(combat.address);
    await shop.enableSales();
    await wld.mint(player.address, ethers.parseUnits("5000", 18));
    await wld.connect(player).approve(await shop.getAddress(), ethers.MaxUint256);
    return { owner, player, combat, revenue, wld, manager, shop };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("locks avatar price and revenue recipient permanently after first sale activation", async function () {
    const { owner, shop, revenue } = await fixture();
    expect(await shop.configurationLocked()).to.equal(true);
    await shop.disableSales();
    await expect(shop.setAvatarPrice(ethers.parseEther("3")))
      .to.be.revertedWithCustomError(shop, "ConfigurationLocked");
    await expect(shop.setRevenueRecipient(owner.address))
      .to.be.revertedWithCustomError(shop, "ConfigurationLocked");
    await shop.setCombatEngine(revenue.address);
  });

  it("allows unlimited avatar purchases and consumes exactly one avatar per attack", async function () {
    const { player, combat, revenue, wld, shop } = await fixture();
    await shop.connect(player).buyAvatars(1000);
    expect(await shop.remainingAvatars(player.address)).to.equal(1000);
    expect(await wld.balanceOf(revenue.address)).to.equal(ethers.parseUnits("2000", 18));

    const before = await ethers.provider.getBlock("latest");
    const tx = await shop.connect(combat).consumeAvatar(player.address);
    const receipt = await tx.wait();
    const consumed = await shop.windowStartedAt(player.address);
    expect(consumed).to.equal(BigInt(receipt.blockNumber ? (await ethers.provider.getBlock(receipt.blockNumber)).timestamp : before.timestamp));
    expect(await shop.remainingAvatars(player.address)).to.equal(999);
    await shop.connect(combat).consumeAvatar(player.address);
    expect(await shop.remainingAvatars(player.address)).to.equal(998);
  });

  it("expires only unused avatars at six hours and starts a fresh window on a later purchase", async function () {
    const { player, combat, manager, shop } = await fixture();
    await shop.connect(player).buyAvatars(10);
    await shop.connect(combat).consumeAvatar(player.address);
    const endsAt = Number(await shop.windowEndsAt(player.address));
    await moveTo(endsAt);
    expect(await shop.remainingAvatars(player.address)).to.equal(0);
    await shop.connect(player).buyAvatars(3);
    expect(await shop.windowStartedAt(player.address)).to.equal(0);
    expect(await shop.remainingAvatars(player.address)).to.equal(3);
    await shop.connect(combat).consumeAvatar(player.address);
    expect(await shop.remainingAvatars(player.address)).to.equal(2);
    expect(await shop.windowEndsAt(player.address)).to.be.greaterThan(endsAt);
  });

  it("freezes the six-hour avatar window during an emergency pause", async function () {
    const { player, combat, manager, shop } = await fixture();
    await shop.connect(player).buyAvatars(4);
    await shop.connect(combat).consumeAvatar(player.address);
    const endsAt = await shop.windowEndsAt(player.address);
    await manager.pauseGame("test pause");
    const gameAtPause = await manager.gameTimestamp();
    const block = await ethers.provider.getBlock("latest");
    await moveTo(block.timestamp + 2 * 60 * 60);
    expect(await manager.gameTimestamp()).to.equal(gameAtPause);
    expect(await shop.remainingAvatars(player.address)).to.equal(3);
    await manager.resumeGame("test resume");
    expect(await shop.windowEndsAt(player.address)).to.equal(endsAt);
  });
});
