const { expect } = require("chai");
const { ethers } = require("hardhat");

const APPROVED_TOP30_BPS = [
  2000, 1500, 1000, 800, 700, 600, 500, 400, 300, 200,
  150, 150, 150, 150, 150, 150, 150, 150, 150, 150,
  50, 50, 50, 50, 50, 50, 50, 50, 50, 50
];

describe("Seasonal land sale", function () {
  async function deployFixture(configureInventory = true) {
    const [owner, buyer, development, creator, outsider] = await ethers.getSigners();
    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 4 * 24 * 60 * 60);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 30);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, APPROVED_TOP30_BPS);
    const Closure = await ethers.getContractFactory("MockSeasonClosure");
    const closure = await Closure.deploy();
    await manager.setSeasonClosureModules(1, await closure.getAddress(), await closure.getAddress(), await closure.getAddress());

    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    await land.setSeasonClock(await manager.getAddress());
    if (configureInventory) await land.configureSeasonInventory(1, 18000, 16500, 1500);
    const price = ethers.parseUnits("1", 18);
    const Sale = await ethers.getContractFactory("SeasonalLandSale");
    const sale = await Sale.deploy(
      owner.address, await wld.getAddress(), await land.getAddress(), await manager.getAddress(),
      await vault.getAddress(), development.address, creator.address, price
    );
    await vault.setSaleAuthorization(await sale.getAddress(), true);
    await land.setSale(await sale.getAddress());
    await wld.mint(buyer.address, ethers.parseUnits("100", 18));
    await wld.connect(buyer).approve(await sale.getAddress(), ethers.MaxUint256);
    return { owner, buyer, development, creator, outsider, wld, manager, vault, land, sale, price, closure };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("configures each season's total, sale allocation and reward reserve before presale", async function () {
    const { owner, buyer, manager, land, sale } = await deployFixture(false);
    await expect(land.configureSeasonInventory(1, 100, 90, 10))
      .to.emit(land, "SeasonInventoryConfigured")
      .withArgs(1, 18000, 16500, 1500, 100, 90, 10);
    expect(await land.inventoryForSeason(1)).to.deep.equal([100n, 90n, 10n]);
    expect(await land.maxLandsForSeason(1)).to.equal(100);
    expect(await land.saleLandsForSeason(1)).to.equal(90);
    expect(await land.rewardReserveForSeason(1)).to.equal(10);

    const season = await manager.seasons(1);
    await sale.connect(owner).startSale();
    await moveTo(Number(season.startTime) - 3 * 24 * 60 * 60);
    await sale.connect(buyer).buyLand();
    await expect(land.configureSeasonInventory(1, 200, 180, 20))
      .to.be.revertedWithCustomError(land, "InventoryLocked");
    expect(await land.maxLandsForSeason(1)).to.equal(100);
    expect(await land.ownerOf(1)).to.equal(buyer.address);
  });

  it("rejects inventory splits that do not account for the full total", async function () {
    const { manager, land } = await deployFixture();
    await land.setSeasonClock(await manager.getAddress());
    await expect(land.configureSeasonInventory(1, 100, 80, 10))
      .to.be.revertedWithCustomError(land, "InvalidInventory");
  });

  it("rejects any parcel price other than the fixed 1 WLD", async function () {
    const [owner, development, creator] = await ethers.getSigners();
    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    const Sale = await ethers.getContractFactory("SeasonalLandSale");
    await expect(Sale.deploy(
      owner.address, await wld.getAddress(), await land.getAddress(), await manager.getAddress(),
      await vault.getAddress(), development.address, creator.address, ethers.parseEther("2")
    )).to.be.revertedWithCustomError(Sale, "InvalidPrice");
  });

  it("splits each presale purchase 70/20/10 and credits the correct season pool", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, manager, price } = await deployFixture();
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "SaleNotStarted");
    await sale.connect(owner).startSale();
    const season = await manager.seasons(1);
    await moveTo(Number(season.startTime) - 3 * 24 * 60 * 60);
    const prizeAmount = price * 7000n / 10000n;
    const developmentAmount = price * 2000n / 10000n;
    const creatorAmount = price - prizeAmount - developmentAmount;
    await expect(sale.connect(buyer).buyLand())
      .to.emit(sale, "LandPurchased")
      .withArgs(buyer.address, 1, 1, price, prizeAmount, developmentAmount, creatorAmount);
    expect(await land.ownerOf(1)).to.equal(buyer.address);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prizeAmount);
    expect(await vault.prizePool(1)).to.equal(prizeAmount);
    expect(await wld.balanceOf(development.address)).to.equal(developmentAmount);
    expect(await wld.balanceOf(creator.address)).to.equal(creatorAmount);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0);
  });

  it("rejects purchases before the presale and once Conflict begins", async function () {
    const { owner, buyer, sale, manager } = await deployFixture();
    await sale.connect(owner).startSale();
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
    const season = await manager.seasons(1);
    await moveTo(Number(season.startTime) + 5 * 24 * 60 * 60);
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
  });

  it("routes purchases to the next season only after verified close and a three-day maintenance interval", async function () {
    const { owner, buyer, manager, vault, land, sale, price, closure } = await deployFixture();
    const firstSeason = await manager.seasons(1);
    await sale.connect(owner).startSale();
    await moveTo(Number(firstSeason.startTime) - 3 * 24 * 60 * 60);
    await sale.connect(buyer).buyLand();
    expect(await vault.prizePool(1)).to.equal(price * 7000n / 10000n);

    await moveTo(Number(firstSeason.endTime));
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
    await manager.verifySeasonClose(1);

    const nextStart = (await manager.gameTimestamp()) + 6n * 24n * 60n * 60n + 3600n;
    await manager.createSeason("Season 2", "S2", nextStart);
    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking2 = await Ranking.deploy(await manager.getAddress(), 2, 30);
    await manager.setSeasonRankingEngine(2, await ranking2.getAddress());
    await vault.setRankingEngine(2, await ranking2.getAddress());
    await vault.setPrizeSchedule(2, APPROVED_TOP30_BPS);
    await manager.setSeasonClosureModules(2, await closure.getAddress(), await closure.getAddress(), await vault.getAddress());

    await moveTo(Number((await manager.seasons(2)).startTime) - 3 * 24 * 60 * 60);
    await sale.connect(buyer).buyLand();
    expect(await vault.prizePool(2)).to.equal(price * 7000n / 10000n);
    expect(await land.ownerOf(1000000001)).to.equal(buyer.address);
    expect(await land.seasonOfLand(1000000001)).to.equal(2);
    expect(await land.localLandId(1000000001)).to.equal(1);
    expect(await land.totalMintedForSeason(1)).to.equal(1);
    expect(await land.totalMintedForSeason(2)).to.equal(1);
    expect(await land.landCountOfSeason(buyer.address, 1)).to.equal(1);
    expect(await land.landCountOfSeason(buyer.address, 2)).to.equal(1);
  });

  it("keeps parcel purchases open for all five days of Preparation and closes them at Conflict", async function () {
    const { owner, buyer, manager, sale, land } = await deployFixture();
    await sale.connect(owner).startSale();
    const season = await manager.seasons(1);
    await moveTo(Number(season.startTime));
    await sale.connect(buyer).buyLand();
    expect(await land.seasonOfLand(1)).to.equal(1);

    await moveTo(Number(season.startTime) + 5 * 24 * 60 * 60);
    await expect(sale.connect(buyer).buyLand())
      .to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
  });

  it("refuses purchases when no season presale is open", async function () {
    const [owner, buyer, development, creator] = await ethers.getSigners();
    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    const Sale = await ethers.getContractFactory("SeasonalLandSale");
    const sale = await Sale.deploy(owner.address, await wld.getAddress(), await land.getAddress(),
      await manager.getAddress(), await vault.getAddress(), development.address, creator.address,
      ethers.parseUnits("1", 18));
    await vault.setSaleAuthorization(await sale.getAddress(), true);
    await land.setSale(await sale.getAddress());
    await sale.connect(owner).startSale();
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
  });

  it("does not permit minting outside the configured sale", async function () {
    const { outsider, land } = await deployFixture();
    await expect(land.connect(outsider).mintTo(outsider.address, 1, 1)).to.be.revertedWithCustomError(land, "OnlySale");
  });

  it("locks the sale destination and cannot reconfigure the NFT sale", async function () {
    const { owner, outsider, land, sale } = await deployFixture();
    await expect(land.connect(owner).setSale(outsider.address)).to.be.revertedWithCustomError(land, "SaleAlreadyConfigured");
    await sale.connect(owner).startSale();
    await expect(sale.connect(owner).startSale()).to.be.revertedWithCustomError(sale, "SaleAlreadyStarted");
  });

  it("pauses purchases without allowing funds to be withdrawn", async function () {
    const { owner, buyer, sale, manager } = await deployFixture();
    await sale.connect(owner).startSale();
    await sale.connect(owner).pauseSale();
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "EnforcedPause");
    await sale.connect(owner).resumeSale();
    const season = await manager.seasons(1);
    await moveTo(Number(season.startTime) - 3 * 24 * 60 * 60);
    await sale.connect(buyer).buyLand();
  });

  it("makes parcels soulbound: transfers and approvals are permanently disabled", async function () {
    const { owner, buyer, outsider, land, sale, manager } = await deployFixture();
    await sale.connect(owner).startSale();
    const season = await manager.seasons(1);
    await moveTo(Number(season.startTime) - 3 * 24 * 60 * 60);
    await sale.connect(buyer).buyLand();
    await expect(land.connect(buyer).transferFrom(buyer.address, outsider.address, 1))
      .to.be.revertedWithCustomError(land, "SoulboundNonTransferable");
    await expect(land.connect(buyer)["safeTransferFrom(address,address,uint256)"](buyer.address, outsider.address, 1))
      .to.be.revertedWithCustomError(land, "SoulboundNonTransferable");
    await expect(land.connect(buyer).approve(outsider.address, 1))
      .to.be.revertedWithCustomError(land, "SoulboundApprovalsDisabled");
    await expect(land.connect(buyer).setApprovalForAll(outsider.address, true))
      .to.be.revertedWithCustomError(land, "SoulboundApprovalsDisabled");
    expect(await land.ownerOf(1)).to.equal(buyer.address);
  });
});
