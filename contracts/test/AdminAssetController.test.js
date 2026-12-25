const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Registered player administration and atomic asset grants", function () {
  async function fixture() {
    const [owner, player, outsider, unregistered] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 1000);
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
    return { owner, player, outsider, unregistered, manager, registry, land, avatar, progression, controller };
  }

  async function fundPlayerForParcelUpgrades(context, landId, specialization) {
    const { owner, player, manager, land, progression, controller } = context;
    await controller.connect(owner).grantLand(1, player.address, landId, 1, specialization);
    const season = await manager.seasons(1);
    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(
      await land.getAddress(), await manager.getAddress(), 1, ethers.parseEther("100")
    );
    await manager.setSeasonModule(1, await production.getAddress(), true, false);
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime)]);
    await ethers.provider.send("evm_mine", []);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) + 3 * 3600]);
    await ethers.provider.send("evm_mine", []);
    await production.connect(player).claimProduction([landId]);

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

  it("blocks parcel and avatar grants at the exact season end while allowing the next season", async function () {
    const { owner, player, manager, land, avatar, controller } = await fixture();
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(first.endTime));
    const second = await manager.seasons(2);

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(first.endTime)]);
    await ethers.provider.send("evm_mine", []);

    await expect(controller.connect(owner).grantLand(1, player.address, 16501, 1, 0))
      .to.be.revertedWithCustomError(controller, "SeasonAlreadyEnded");
    await expect(controller.connect(owner).grantAvatars(1, player.address, 1))
      .to.be.revertedWithCustomError(controller, "SeasonAlreadyEnded");

    await expect(controller.connect(owner).grantAvatars(2, player.address, 2))
      .to.be.revertedWithCustomError(controller, "AvatarGrantTooEarly");
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(second.startTime) + 7 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
    await expect(controller.connect(owner).grantAvatars(2, player.address, 2))
      .to.emit(controller, "AvatarsGranted")
      .withArgs(2, owner.address, player.address, 2, 1);
    expect(await avatar.avatarCountOf(player.address)).to.equal(2);
    expect(await land.exists(16501)).to.equal(false);
    expect(second.token).not.to.equal(ethers.ZeroAddress);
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
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime)]);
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
    await manager.createSeason("Season 2", "S2", Number(season.endTime) + 1000);
    const nextSeason = await manager.seasons(2);
    const Progression = await ethers.getContractFactory("LandProgression");
    const unlinked = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), nextSeason.token, 2, owner.address, ethers.ZeroAddress
    );
    await expect(controller.connect(owner).setSeasonProgression(2, await unlinked.getAddress()))
      .to.be.revertedWithCustomError(controller, "InvalidProgression");
  });

  it("allows the Safe owner to bind exactly one progression for each future season", async function () {
    const { owner, manager, registry, land, avatar, controller } = await fixture();
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(first.endTime));
    const second = await manager.seasons(2);
    const Progression = await ethers.getContractFactory("LandProgression");
    const progression2 = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), second.token, 2, owner.address,
      await controller.getAddress()
    );
    await expect(controller.connect(owner).setSeasonProgression(2, await progression2.getAddress()))
      .to.emit(controller, "SeasonProgressionConfigured")
      .withArgs(2, await progression2.getAddress());
    expect(await controller.progressionForSeason(2)).to.equal(await progression2.getAddress());
    await expect(controller.connect(owner).setSeasonProgression(2, await progression2.getAddress()))
      .to.be.revertedWithCustomError(controller, "ProgressionAlreadyConfigured");
    const player = (await ethers.getSigners())[1];
    await controller.connect(owner).grantLand(2, player.address, 16506, 2, 1);
    expect(await land.ownerOf(16506)).to.equal(player.address);
    expect(await progression2.levelOf(16506)).to.equal(2);
  });

  it("locks future progression linkage at the exact season start", async function () {
    const { owner, manager, land, controller } = await fixture();
    const first = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", Number(first.endTime));
    const second = await manager.seasons(2);
    const Progression = await ethers.getContractFactory("LandProgression");
    const progression2 = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), second.token, 2, owner.address,
      await controller.getAddress()
    );

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(second.startTime)]);
    await ethers.provider.send("evm_mine", []);
    await expect(controller.connect(owner).setSeasonProgression(2, await progression2.getAddress()))
      .to.be.revertedWithCustomError(controller, "ConfigurationLocked");
    expect(await controller.progressionForSeason(2)).to.equal(ethers.ZeroAddress);
  });

  it("charges the 25% surcharge on every upgrade of mining and defensive parcels", async function () {
    const expectedCosts = ["12.5", "25", "50", "100"];
    for (const specialization of [1, 2]) {
      const context = await fixture();
      const { player, progression } = context;
      const landId = 16520 + specialization;
      const token = await fundPlayerForParcelUpgrades(context, landId, specialization);
      expect(await token.balanceOf(player.address)).to.equal(ethers.parseEther("300"));

      for (let index = 0; index < expectedCosts.length; index++) {
        const previousLevel = index + 1;
        const nextLevel = previousLevel + 1;
        const expectedCost = ethers.parseEther(expectedCosts[index]);
        await expect(progression.connect(player).upgradeLand(landId, specialization))
          .to.emit(progression, "LandUpgraded")
          .withArgs(player.address, landId, previousLevel, nextLevel, specialization, expectedCost);
      }

      expect(await progression.levelOf(landId)).to.equal(5);
      expect(await token.balanceOf(player.address)).to.equal(ethers.parseEther("112.5"));
    }
  });

  it("charges only the base 10, 20, 40 and 80 CLY costs for common parcels", async function () {
    const context = await fixture();
    const { player, progression } = context;
    const landId = 16530;
    const token = await fundPlayerForParcelUpgrades(context, landId, 0);
    const expectedCosts = ["10", "20", "40", "80"];

    for (let index = 0; index < expectedCosts.length; index++) {
      const previousLevel = index + 1;
      const expectedCost = ethers.parseEther(expectedCosts[index]);
      await expect(progression.connect(player).upgradeLand(landId, 0))
        .to.emit(progression, "LandUpgraded")
        .withArgs(player.address, landId, previousLevel, previousLevel + 1, 0, expectedCost);
    }

    expect(await progression.levelOf(landId)).to.equal(5);
    expect(await token.balanceOf(player.address)).to.equal(ethers.parseEther("150"));
  });

});
