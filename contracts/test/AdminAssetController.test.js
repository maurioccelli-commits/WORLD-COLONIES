const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Registered player administration and atomic asset grants", function () {
  async function fixture() {
    const [owner, player, outsider, unregistered] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 1000, 15);
    const season = await manager.seasons(1);

    const Registry = await ethers.getContractFactory("PlayerRegistry");
    const registry = await Registry.deploy(owner.address);
    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await Land.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const Avatar = await ethers.getContractFactory("CombatAvatarNFT");
    const avatar = await Avatar.deploy(owner.address);
    await avatar.configureSeasonIdentity(1);
    const Progression = await ethers.getContractFactory("LandProgression");
    const progression = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), season.token, 1, owner.address, ethers.ZeroAddress
    );
    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("3000"));
    await production.setLandProgression(await progression.getAddress());
    await progression.setProductionEngine(await production.getAddress());
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Controller = await ethers.getContractFactory("AdminAssetController");
    const controller = await Controller.deploy(
      owner.address, await registry.getAddress(), await land.getAddress(),
      await avatar.getAddress(), 1, await progression.getAddress()
    );
    await land.setPlayerRegistry(await registry.getAddress());
    await avatar.setPlayerRegistry(await registry.getAddress());
    await land.setAdminController(await controller.getAddress());
    await avatar.setAdminController(await controller.getAddress());
    await progression.setAdminController(await controller.getAddress());
    await registry.connect(player).register();
    return { owner, player, outsider, unregistered, manager, registry, land, avatar, progression, production, controller };
  }

  async function fundPlayerForParcelUpgrades(context, landId, specialization) {
    const { owner, player, manager, production, progression, controller, land } = context;
    await controller.connect(owner).grantLand(1, player.address, landId, 1, specialization);
    const season = await manager.seasons(1);

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime)]);
    await ethers.provider.send("evm_mine", []);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) + 3 * 3600]);
    await ethers.provider.send("evm_mine", []);
    await production.connect(player).claimProduction();
    const mintedAt = Number(await land.mintedAt(landId));
    const latest = (await ethers.provider.getBlock("latest")).timestamp;
    await ethers.provider.send("evm_setNextBlockTimestamp", [Math.max(mintedAt + 6 * 3600, latest + 1)]);
    await ethers.provider.send("evm_mine", []);

    return await ethers.getContractAt("SeasonToken", season.token);
  }



  it("locks progression controller setup when manager ownership has moved", async function () {
    const { owner, outsider, manager, land, controller } = await fixture();
    const season = await manager.seasons(1);
    const Progression = await ethers.getContractFactory("LandProgression");
    const unconfigured = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), season.token, 1, owner.address, ethers.ZeroAddress
    );
    await manager.transferOwnership(outsider.address);
    await expect(unconfigured.connect(owner).setAdminController(await controller.getAddress()))
      .to.be.revertedWithCustomError(unconfigured, "AdminOwnerMismatch");
    await unconfigured.transferOwnership(outsider.address);
    await unconfigured.connect(outsider).setAdminController(await controller.getAddress());
    expect(await unconfigured.adminController()).to.equal(await controller.getAddress());
  });

  it("continues to grant assets after ownership is transferred to the multisig", async function () {
    const { owner, outsider, player, manager, registry, progression, controller, land } = await fixture();
    await manager.transferOwnership(outsider.address);
    await expect(controller.connect(owner).grantLand(1, player.address, 17999, 3, 2))
      .to.be.revertedWithCustomError(controller, "AdminOwnerMismatch");
    await registry.transferOwnership(outsider.address);
    await progression.transferOwnership(outsider.address);
    await controller.transferOwnership(outsider.address);
    await controller.connect(outsider).grantLand(1, player.address, 17999, 3, 2);
    expect(await land.ownerOf(17999)).to.equal(player.address);
    expect(await land.existingLandIdsLength()).to.equal(1n);
    expect(await land.existingLandIdAt(0)).to.equal(17999n);
    expect(await progression.levelOf(17999)).to.equal(3);
    expect(await progression.specializationOf(17999)).to.equal(2);
    await expect(controller.connect(owner).grantLand(1, player.address, 18002, 1, 0))
      .to.be.revertedWithCustomError(controller, "OwnableUnauthorizedAccount");
  });

  it("rejects a progression owned by an address different from SeasonManager", async function () {
    const { outsider, land, manager } = await fixture();
    const season = await manager.seasons(1);
    const Progression = await ethers.getContractFactory("LandProgression");
    await expect(Progression.deploy(
      await land.getAddress(), await manager.getAddress(), season.token, 1, outsider.address, ethers.ZeroAddress
    )).to.be.revertedWithCustomError(Progression, "AdminOwnerMismatch");
  });

  it("registers a wallet permanently and prevents duplicate registration", async function () {
    const { player, registry } = await fixture();
    expect(await registry.isRegistered(player.address)).to.equal(true);
    expect(await registry.totalRegistered()).to.equal(1);
    expect(await registry.registeredAt(player.address)).to.be.greaterThan(0);
    await expect(registry.connect(player).register()).to.be.revertedWithCustomError(registry, "AlreadyRegistered");
  });

  it("atomically grants a common parcel with any valid level to a registered player", async function () {
    const { owner, player, land, progression, controller } = await fixture();
    await expect(controller.connect(owner).grantLand(1, player.address, 18000, 5, 0))
      .to.emit(controller, "LandGranted")
      .withArgs(owner.address, player.address, 18000, 5, 0);
    expect(await land.ownerOf(18000)).to.equal(player.address);
    expect(await land.landCountOf(player.address)).to.equal(1);
    expect(await progression.levelOf(18000)).to.equal(5);
    expect(await progression.specializationOf(18000)).to.equal(0);
  });

  it("supports mining and defensive specializations at levels 1 through 5", async function () {
    const { owner, player, progression, controller } = await fixture();
    await controller.connect(owner).grantLand(1, player.address, 16501, 1, 1);
    await controller.connect(owner).grantLand(1, player.address, 16502, 3, 1);
    await controller.connect(owner).grantLand(1, player.address, 16503, 4, 2);
    await controller.connect(owner).grantLand(1, player.address, 16504, 5, 2);
    expect(await progression.levelOf(16501)).to.equal(1);
    expect(await progression.specializationOf(16501)).to.equal(1);
    expect(await progression.levelOf(16502)).to.equal(3);
    expect(await progression.specializationOf(16502)).to.equal(1);
    expect(await progression.levelOf(16503)).to.equal(4);
    expect(await progression.specializationOf(16503)).to.equal(2);
    expect(await progression.levelOf(16504)).to.equal(5);
    expect(await progression.specializationOf(16504)).to.equal(2);
    expect(await progression.defensiveParcelCountOf(player.address)).to.equal(2);
  });


  it("accepts every combination of common, mining and defensive parcel levels 1 through 5", async function () {
    const { owner, player, land, progression, controller } = await fixture();
    let landId = 16510;
    for (let specialization = 0; specialization <= 2; specialization++) {
      for (let level = 1; level <= 5; level++) {
        await controller.connect(owner).grantLand(1, player.address, landId, level, specialization);
        expect(await land.ownerOf(landId)).to.equal(player.address);
        expect(await progression.levelOf(landId)).to.equal(level);
        expect(await progression.specializationOf(landId)).to.equal(specialization);
        landId += 1;
      }
    }
    expect(await progression.defensiveParcelCountOf(player.address)).to.equal(5);
  });

  it("rejects unregistered recipients, invalid levels, invalid types and duplicate parcel IDs", async function () {
    const { owner, player, unregistered, land, controller } = await fixture();
    await expect(controller.connect(owner).grantLand(1, unregistered.address, 1, 1, 0))
      .to.be.revertedWithCustomError(controller, "PlayerNotRegistered");
    await expect(controller.connect(owner).grantLand(1, player.address, 16501, 0, 0))
      .to.be.revertedWithCustomError(controller, "InvalidLevel");
    await expect(controller.connect(owner).grantLand(1, player.address, 16501, 6, 0))
      .to.be.revertedWithCustomError(controller, "InvalidLevel");
    await expect(controller.connect(owner).grantLand(1, player.address, 16501, 1, 3))
      .to.be.revertedWithCustomError(controller, "InvalidSpecialization");
    await controller.connect(owner).grantLand(1, player.address, 16501, 1, 0);
    await expect(controller.connect(owner).grantLand(1, player.address, 16501, 2, 1))
      .to.be.revertedWithCustomError(land, "ParcelAlreadyMinted");
    await expect(controller.connect(owner).grantLand(1, player.address, 16500, 1, 0))
      .to.be.revertedWithCustomError(land, "InvalidLandId");
  });

  it("grants avatars only to registered players and enforces per-operation quantity limits", async function () {
    const { owner, player, unregistered, avatar, controller, manager } = await fixture();
    const season = await manager.seasons(1);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) + 7 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
    await expect(controller.connect(owner).grantAvatars(1, unregistered.address, 1))
      .to.be.revertedWithCustomError(controller, "PlayerNotRegistered");
    await expect(controller.connect(owner).grantAvatars(1, player.address, 0))
      .to.be.revertedWithCustomError(controller, "InvalidQuantity");
    await expect(controller.connect(owner).grantAvatars(1, player.address, 101))
      .to.be.revertedWithCustomError(controller, "InvalidQuantity");
    await expect(controller.connect(owner).grantAvatars(1, player.address, 3))
      .to.emit(controller, "AvatarsGranted")
      .withArgs(1, owner.address, player.address, 3, 1);
    expect(await avatar.totalMinted()).to.equal(3);
    expect(await avatar.avatarCountOf(player.address)).to.equal(3);
    expect(await avatar.ownerOf(3)).to.equal(player.address);
  });

  it("blocks grants at season end and rejects using one season controller for another season", async function () {
    const { owner, player, manager, land, controller } = await fixture();
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(first.endTime), 15);
    const second = await manager.seasons(2);

    await expect(controller.connect(owner).grantLand(2, player.address, 16501, 1, 0))
      .to.be.revertedWithCustomError(controller, "InvalidSeason");
    await expect(controller.connect(owner).grantAvatars(2, player.address, 1))
      .to.be.revertedWithCustomError(controller, "InvalidSeason");

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(first.endTime)]);
    await ethers.provider.send("evm_mine", []);
    await expect(controller.connect(owner).grantLand(1, player.address, 16501, 1, 0))
      .to.be.revertedWithCustomError(controller, "SeasonAlreadyEnded");
    await expect(controller.connect(owner).grantAvatars(1, player.address, 1))
      .to.be.revertedWithCustomError(controller, "SeasonAlreadyEnded");
    expect(await controller.seasonId()).to.equal(1n);
    expect(second.token).not.to.equal(ethers.ZeroAddress);
    expect(await land.exists(16501)).to.equal(false);
  });

  it("restricts all grants to the configured controller and Safe owner", async function () {
    const { player, outsider, land, controller } = await fixture();
    await expect(land.connect(outsider).adminMintTo(player.address, 9))
      .to.be.revertedWithCustomError(land, "OnlyAdminController");
    await expect(controller.connect(outsider).grantAvatars(1, player.address, 1))
      .to.be.revertedWithCustomError(controller, "OwnableUnauthorizedAccount");
  });

  it("keeps a granted specialization locked when a level-one parcel is upgraded", async function () {
    const { owner, player, manager, registry, land, progression, controller } = await fixture();
    const season = await manager.seasons(1);
    const SeasonToken = await ethers.getContractAt("SeasonToken", season.token);
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);
    await controller.connect(owner).grantLand(1, player.address, 16505, 1, 1);
    const mintedAt = Number(await land.mintedAt(16505));
    await ethers.provider.send("evm_setNextBlockTimestamp", [mintedAt + 6 * 3600]);
    await ethers.provider.send("evm_mine", []);
    // The progression module burns free balance; mint test balance through an authorized module is deliberately not part of the grant controller.
    await expect(progression.connect(player).upgradeLand(16505, 2))
      .to.be.revertedWithCustomError(progression, "SpecializationLocked");
    await expect(progression.connect(player).upgradeLand(16505, 1))
      .to.be.revertedWithCustomError(SeasonToken, "InsufficientFreeBalance");
  });


  it("rejects a future progression that is not linked to this grant controller", async function () {
    const { owner, manager, land, controller } = await fixture();
    const season = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(season.endTime) + 1000, 15);
    const nextSeason = await manager.seasons(2);
    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land2 = await Land.deploy(owner.address);
    await land2.configureSeasonIdentity(2);
    const Progression = await ethers.getContractFactory("LandProgression");
    const unlinked = await Progression.deploy(
      await land2.getAddress(), await manager.getAddress(), nextSeason.token, 2, owner.address, ethers.ZeroAddress
    );
    await expect(controller.connect(owner).setSeasonProgression(2, await unlinked.getAddress()))
      .to.be.revertedWithCustomError(controller, "InvalidSeason");
  });

  it("deploys a separate NFT pair and admin controller for each new season", async function () {
    const { owner, player, manager, registry, controller } = await fixture();
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(first.endTime), 15);
    const second = await manager.seasons(2);
    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land2 = await Land.deploy(owner.address);
    await land2.configureSeasonIdentity(2);
    await land2.setPlayerRegistry(await registry.getAddress());
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter2 = await Minter.deploy(await land2.getAddress());
    await land2.setSale(await minter2.getAddress());
    await minter2.mint(player.address, 1);
    const Avatar = await ethers.getContractFactory("CombatAvatarNFT");
    const avatar2 = await Avatar.deploy(owner.address);
    await avatar2.configureSeasonIdentity(2);
    await avatar2.setPlayerRegistry(await registry.getAddress());
    const Progression = await ethers.getContractFactory("LandProgression");
    const progression2 = await Progression.deploy(
      await land2.getAddress(), await manager.getAddress(), second.token, 2, owner.address, ethers.ZeroAddress
    );
    const Controller = await ethers.getContractFactory("AdminAssetController");
    const controller2 = await Controller.deploy(
      owner.address, await registry.getAddress(), await land2.getAddress(),
      await avatar2.getAddress(), 2, await progression2.getAddress()
    );
    await land2.setAdminController(await controller2.getAddress());
    await avatar2.setAdminController(await controller2.getAddress());
    await progression2.setAdminController(await controller2.getAddress());

    await expect(controller.connect(owner).grantLand(2, player.address, 16501, 2, 1))
      .to.be.revertedWithCustomError(controller, "InvalidSeason");
    await controller2.connect(owner).grantLand(2, player.address, 16501, 2, 1);
    expect(await controller2.seasonId()).to.equal(2n);
    expect(await land2.ownerOf(16501)).to.equal(player.address);
    expect(await land2.existingLandIdsLength()).to.equal(2n);
    expect(await land2.existingLandIdAt(0)).to.equal(1n);
    expect(await land2.existingLandIdAt(1)).to.equal(16501n);
    const metadata = JSON.parse(Buffer.from((await land2.tokenURI(1)).split(",")[1], "base64").toString("utf8"));
    expect(metadata.name).to.equal("PLOT S2 00001");
    expect(await progression2.levelOf(16501)).to.equal(2);
  });

  it("does not permit a season-one controller to bind a season-two progression", async function () {
    const { owner, manager, land, controller } = await fixture();
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(first.endTime), 15);
    const second = await manager.seasons(2);
    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land2 = await Land.deploy(owner.address);
    await land2.configureSeasonIdentity(2);
    const Progression = await ethers.getContractFactory("LandProgression");
    const progression2 = await Progression.deploy(
      await land2.getAddress(), await manager.getAddress(), second.token, 2, owner.address,
      await controller.getAddress()
    );

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(second.startTime)]);
    await ethers.provider.send("evm_mine", []);
    await expect(controller.connect(owner).setSeasonProgression(2, await progression2.getAddress()))
      .to.be.revertedWithCustomError(controller, "InvalidSeason");
    expect(await controller.progressionForSeason(2)).to.equal(ethers.ZeroAddress);
  });

  it("charges the 25% surcharge on every upgrade of mining and defensive parcels", async function () {
    const expectedCosts = ["12.5", "25", "50", "100", "200", "400", "800", "1600", "3200"];
    for (const specialization of [1, 2]) {
      const context = await fixture();
      const { player, progression } = context;
      const landId = 16520 + specialization;
      const token = await fundPlayerForParcelUpgrades(context, landId, specialization);
      expect(await token.balanceOf(player.address)).to.be.greaterThanOrEqual(ethers.parseEther(specialization === 1 ? "9225" : "9000"));
      expect(await token.balanceOf(player.address)).to.be.lessThan(ethers.parseEther(specialization === 1 ? "9226" : "9001"));

      for (let index = 0; index < expectedCosts.length; index++) {
        if (index > 0) {
          const lastUpgradeAt = Number(await progression.lastUpgradeAt(landId));
          await ethers.provider.send("evm_setNextBlockTimestamp", [lastUpgradeAt + 6 * 3600]);
        }
        const previousLevel = index + 1;
        const nextLevel = previousLevel + 1;
        const expectedCost = ethers.parseEther(expectedCosts[index]);
        await expect(progression.connect(player).upgradeLand(landId, specialization))
          .to.emit(progression, "LandUpgraded")
          .withArgs(player.address, landId, previousLevel, nextLevel, specialization, expectedCost);
      }

      expect(await progression.levelOf(landId)).to.equal(10);
      expect(await token.balanceOf(player.address)).to.be.greaterThanOrEqual(ethers.parseEther(specialization === 1 ? "2837.5" : "2612.5"));
    }
  });

  it("charges the base doubling costs through level ten for common parcels", async function () {
    const context = await fixture();
    const { player, progression } = context;
    const landId = 16530;
    const token = await fundPlayerForParcelUpgrades(context, landId, 0);
    const expectedCosts = ["10", "20", "40", "80", "160", "320", "640", "1280", "2560"];

    for (let index = 0; index < expectedCosts.length; index++) {
      if (index > 0) {
        const lastUpgradeAt = Number(await progression.lastUpgradeAt(landId));
        await ethers.provider.send("evm_setNextBlockTimestamp", [lastUpgradeAt + 6 * 3600]);
      }
      const previousLevel = index + 1;
      const expectedCost = ethers.parseEther(expectedCosts[index]);
      await expect(progression.connect(player).upgradeLand(landId, 0))
        .to.emit(progression, "LandUpgraded")
        .withArgs(player.address, landId, previousLevel, previousLevel + 1, 0, expectedCost);
    }

    expect(await progression.levelOf(landId)).to.equal(10);
    expect(await token.balanceOf(player.address)).to.be.greaterThanOrEqual(ethers.parseEther("3890"));
  });

});
