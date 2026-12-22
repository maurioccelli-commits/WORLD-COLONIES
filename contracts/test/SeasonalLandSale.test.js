const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Seasonal land sale", function () {
  async function deployFixture() {
    const [owner, buyer, development, creator, outsider] = await ethers.getSigners();

    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 1000);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 1);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, [10000]);

    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);

    const price = ethers.parseUnits("10", 18);
    const Sale = await ethers.getContractFactory("SeasonalLandSale");
    const sale = await Sale.deploy(
      owner.address,
      await wld.getAddress(),
      await land.getAddress(),
      await manager.getAddress(),
      await vault.getAddress(),
      development.address,
      creator.address,
      price
    );

    await vault.setSaleAuthorization(await sale.getAddress(), true);
    await land.setSale(await sale.getAddress());
    await wld.mint(buyer.address, ethers.parseUnits("100", 18));
    await wld.connect(buyer).approve(await sale.getAddress(), ethers.MaxUint256);

    return { owner, buyer, development, creator, outsider, wld, manager, ranking, vault, land, sale, price };
  }

  it("splits every purchase 70/20/10, records the season pool and mints the next parcel", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();

    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "SaleNotStarted");
    await sale.connect(owner).startSale();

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

  it("refuses to associate a sale with a season whose ranking and prize schedule are incomplete", async function () {
    const [owner, development, creator] = await ethers.getSigners();
    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 1000);
    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    const Sale = await ethers.getContractFactory("SeasonalLandSale");
    const sale = await Sale.deploy(
      owner.address,
      await wld.getAddress(),
      await land.getAddress(),
      await vault.getAddress(),
      development.address,
      creator.address,
      ethers.parseUnits("10", 18)
    );
    await expect(sale.setPrizeSeason(1))
      .to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
  });

  it("refuses purchases when there is no configured current or upcoming prize season", async function () {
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
    const sale = await Sale.deploy(
      owner.address,
      await wld.getAddress(),
      await land.getAddress(),
      await manager.getAddress(),
      await vault.getAddress(),
      development.address,
      creator.address,
      ethers.parseUnits("10", 18)
    );
    await vault.setSaleAuthorization(await sale.getAddress(), true);
    await land.setSale(await sale.getAddress());
    await sale.connect(owner).startSale();
    await expect(sale.connect(buyer).buyLand())
      .to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
  });

  it("routes sale contributions to the next season after the current season closes", async function () {
    const { owner, buyer, manager, vault, wld, land, sale, price } = await deployFixture();
    const firstSeason = await manager.seasons(1);
    await manager.createSeason("Season 2", "S2", firstSeason.endTime);
    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking2 = await Ranking.deploy(await manager.getAddress(), 2, 1);
    await manager.setSeasonRankingEngine(2, await ranking2.getAddress());
    await vault.setRankingEngine(2, await ranking2.getAddress());
    await vault.setPrizeSchedule(2, [10000]);

    await sale.connect(owner).startSale();
    await sale.connect(buyer).buyLand();
    expect(await vault.prizePool(1)).to.equal(price * 7000n / 10000n);

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(firstSeason.endTime)]);
    await ethers.provider.send("evm_mine", []);
    await sale.connect(buyer).buyLand();

    expect(await vault.prizePool(2)).to.equal(price * 7000n / 10000n);
    expect(await land.ownerOf(2)).to.equal(buyer.address);
  });

  it("does not permit minting outside the configured sale", async function () {
    const { outsider, land } = await deployFixture();
    await expect(land.connect(outsider).mintTo(outsider.address, 1))
      .to.be.revertedWithCustomError(land, "OnlySale");
  });

  it("locks the sale destination and cannot reconfigure the NFT sale", async function () {
    const { owner, outsider, land, sale } = await deployFixture();
    await expect(land.connect(owner).setSale(outsider.address))
      .to.be.revertedWithCustomError(land, "SaleAlreadyConfigured");
    await sale.connect(owner).startSale();
    await expect(sale.connect(owner).startSale())
      .to.be.revertedWithCustomError(sale, "SaleAlreadyStarted");
  });

  it("pauses purchases without allowing funds to be withdrawn", async function () {
    const { owner, buyer, sale } = await deployFixture();
    await sale.connect(owner).startSale();
    await sale.connect(owner).pauseSale();
    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "EnforcedPause");
    await sale.connect(owner).resumeSale();
    await sale.connect(buyer).buyLand();
  });

  it("makes parcels soulbound: transfers and approvals are permanently disabled", async function () {
    const { owner, buyer, outsider, land, sale } = await deployFixture();
    await sale.connect(owner).startSale();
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
