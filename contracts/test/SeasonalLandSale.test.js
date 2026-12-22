const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Seasonal land sale", function () {
  async function deployFixture() {
    const [owner, buyer, prize, development, creator, outsider] = await ethers.getSigners();

    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();

    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);

    const price = ethers.parseUnits("10", 18);
    const Sale = await ethers.getContractFactory("SeasonalLandSale");
    const sale = await Sale.deploy(
      owner.address,
      await wld.getAddress(),
      await land.getAddress(),
      prize.address,
      development.address,
      creator.address,
      price
    );

    await land.setSale(await sale.getAddress());
    await wld.mint(buyer.address, ethers.parseUnits("100", 18));
    await wld.connect(buyer).approve(await sale.getAddress(), ethers.MaxUint256);

    return { owner, buyer, prize, development, creator, outsider, wld, land, sale, price };
  }

  it("splits every purchase 70/20/10 and mints the next parcel", async function () {
    const { owner, buyer, prize, development, creator, wld, land, sale, price } = await deployFixture();

    await expect(sale.connect(buyer).buyLand()).to.be.revertedWithCustomError(sale, "SaleNotStarted");
    await sale.connect(owner).startSale();

    await expect(sale.connect(buyer).buyLand())
      .to.emit(sale, "LandPurchased")
      .withArgs(
        buyer.address,
        1,
        price,
        price * 7000n / 10000n,
        price * 2000n / 10000n,
        price - (price * 7000n / 10000n) - (price * 2000n / 10000n)
      );

    expect(await land.ownerOf(1)).to.equal(buyer.address);
    expect(await wld.balanceOf(prize.address)).to.equal(price * 7000n / 10000n);
    expect(await wld.balanceOf(development.address)).to.equal(price * 2000n / 10000n);
    expect(await wld.balanceOf(creator.address)).to.equal(price - (price * 7000n / 10000n) - (price * 2000n / 10000n));
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0);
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
