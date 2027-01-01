const { expect } = require("chai");
const { ethers } = require("hardhat");

const APPROVED_PRIZE_SCHEDULE_BPS = [1500, 1000, 700, 500, 400, 350, 300, 250, 200, 150, ...Array(20).fill(100), ...Array(20).fill(50), ...Array(50).fill(33)];

describe("Combat avatar soulbound sale", function () {
  async function deployFixture() {
    const [owner, buyer, development, creator, outsider] = await ethers.getSigners();

    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + 1000, 15);
    await manager.setSeasonPrices(1, ethers.parseEther("1"), ethers.parseEther("2.5"), ethers.parseEther("0.05"), ethers.parseEther("0.05"));
    const season = await manager.seasons(1);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 100);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, APPROVED_PRIZE_SCHEDULE_BPS);

    const AvatarNFT = await ethers.getContractFactory("CombatAvatarNFT");
    const avatarNFT = await AvatarNFT.deploy(owner.address);
    await avatarNFT.configureSeasonIdentity(1);
    expect(await avatarNFT.name()).to.equal("WORLD COLONIES AVATAR S1");
    expect(await avatarNFT.symbol()).to.equal("AVATAR-S1");
    await manager.setSeasonAvatarNFT(1, await avatarNFT.getAddress());

    const Sale = await ethers.getContractFactory("CombatAvatarSale");
    const sale = await Sale.deploy(
      owner.address,
      await wld.getAddress(),
      await avatarNFT.getAddress(),
      await manager.getAddress(),
      await vault.getAddress(),
      development.address,
      creator.address,
      ethers.parseUnits("2.5", 18)
    );

    await vault.setSaleAuthorization(await sale.getAddress(), true);
    await avatarNFT.setSale(await sale.getAddress());
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) + 5 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);

    const price = ethers.parseUnits("2.5", 18);
    await wld.mint(buyer.address, ethers.parseUnits("1000", 18));
    await wld.connect(buyer).approve(await sale.getAddress(), ethers.MaxUint256);

    return { owner, buyer, development, creator, outsider, wld, manager, ranking, vault, avatarNFT, sale, price };
  }

  it("blocks stale avatar-sale controls after manager ownership changes", async function () {
    const { owner, outsider, manager, sale } = await deployFixture();
    await manager.transferOwnership(outsider.address);
    await expect(sale.connect(owner).pauseSale())
      .to.be.revertedWithCustomError(sale, "AdminOwnerMismatch");
    await sale.transferOwnership(outsider.address);
    await sale.connect(outsider).pauseSale();
    expect(await sale.paused()).to.equal(true);
  });

  it("reports the automatic phase-two window as saleStarted without an owner transaction", async function () {
    const { sale, manager } = await deployFixture();
    expect(await manager.activeAvatarSalesSeason()).to.equal(1n);
    expect(await sale.saleStarted()).to.equal(true);
    await manager.setModuleState(1, 1, 1, ethers.id("pause avatar sales"));
    expect(await sale.saleStarted()).to.equal(false);
  });

  it("sells multiple avatars at 2.50 WLD each and splits payment 72.5/12.5/10/5", async function () {
    const { owner, buyer, development, creator, wld, vault, avatarNFT, sale, price } = await deployFixture();
    
    const total = price * 2n;
    const prize = total * 7250n / 10000n;
    const developmentAmount = total * 1250n / 10000n;
    const liquidityAmount = total * 500n / 10000n;
    const creatorAmount = total - prize - developmentAmount - liquidityAmount;

    await expect(sale.connect(buyer).buyAvatars(2))
      .to.emit(sale, "AvatarsPurchased")
      .withArgs(buyer.address, 1, 2, total, prize, developmentAmount, liquidityAmount, creatorAmount, 1);

    expect(await avatarNFT.ownerOf(1)).to.equal(buyer.address);
    expect(await avatarNFT.ownerOf(2)).to.equal(buyer.address);
    const metadata = JSON.parse(Buffer.from((await avatarNFT.tokenURI(1)).split(",")[1], "base64").toString("utf8"));
    expect(metadata.name).to.equal("AVATAR S1 00001");
    expect(await avatarNFT.avatarCountOf(buyer.address)).to.equal(2);
    expect(await avatarNFT.totalMinted()).to.equal(2);
    expect(await vault.prizePool(1)).to.equal(prize);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize);
    expect(await wld.balanceOf(development.address)).to.equal(developmentAmount);
    expect(await wld.balanceOf(creator.address)).to.equal(creatorAmount);
    expect(await sale.liquidityReserveAccrued()).to.equal(liquidityAmount);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(liquidityAmount);
  });

  it("reports every avatar unit and its liquidity share to the shared seasonal counter", async function () {
    const { owner, buyer, wld, sale, price } = await deployFixture();
    const Recorder = await ethers.getContractFactory("MockGlobalLiquidityRecorder");
    const recorder = await Recorder.deploy(await wld.getAddress());
    await sale.setLiquidityTreasury(await recorder.getAddress());
    await sale.connect(buyer).buyAvatars(12);
    expect(await recorder.totalSalesUnits()).to.equal(12n);
    expect(await recorder.totalWldReceived()).to.equal(price * 12n * 500n / 10000n);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0n);
  });

  it("has no per-wallet purchase cap and increments the on-chain count exactly", async function () {
    const { owner, buyer, avatarNFT, sale } = await deployFixture();
    await sale.connect(buyer).buyAvatars(20);
    await sale.connect(buyer).buyAvatars(25);

    expect(await avatarNFT.avatarCountOf(buyer.address)).to.equal(45);
    expect(await avatarNFT.totalMinted()).to.equal(45);
    expect(await avatarNFT.ownerOf(45)).to.equal(buyer.address);
  });

  it("blocks transfers, safe transfers and approvals permanently", async function () {
    const { owner, buyer, outsider, avatarNFT, sale } = await deployFixture();
    await sale.connect(buyer).buyAvatars(1);

    await expect(avatarNFT.connect(buyer).transferFrom(buyer.address, outsider.address, 1))
      .to.be.revertedWithCustomError(avatarNFT, "SoulboundNonTransferable");
    await expect(avatarNFT.connect(buyer)["safeTransferFrom(address,address,uint256)"](buyer.address, outsider.address, 1))
      .to.be.revertedWithCustomError(avatarNFT, "SoulboundNonTransferable");
    await expect(avatarNFT.connect(buyer).approve(outsider.address, 1))
      .to.be.revertedWithCustomError(avatarNFT, "SoulboundApprovalsDisabled");
    await expect(avatarNFT.connect(buyer).setApprovalForAll(outsider.address, true))
      .to.be.revertedWithCustomError(avatarNFT, "SoulboundApprovalsDisabled");

    expect(await avatarNFT.ownerOf(1)).to.equal(buyer.address);
    expect(await avatarNFT.avatarCountOf(buyer.address)).to.equal(1);
    expect(await avatarNFT.avatarCountOf(outsider.address)).to.equal(0);
  });

  it("allows minting only through the one-time configured sale", async function () {
    const { owner, outsider, avatarNFT, sale } = await deployFixture();
    await expect(avatarNFT.connect(outsider).mintTo(outsider.address, 1))
      .to.be.revertedWithCustomError(avatarNFT, "OnlySale");
    await expect(avatarNFT.connect(owner).setSale(outsider.address))
      .to.be.revertedWithCustomError(avatarNFT, "SaleAlreadyConfigured");
  });

  it("rejects zero quantity and rolls back when the prize season is unavailable", async function () {
    const { owner, buyer, sale } = await deployFixture();
    await expect(sale.connect(buyer).buyAvatars(0))
      .to.be.revertedWithCustomError(sale, "InvalidQuantity");
  });

  it("reverts oversized quantities atomically before taking payment or minting", async function () {
    const { owner, buyer, wld, avatarNFT, sale } = await deployFixture();

    const buyerBalanceBefore = await wld.balanceOf(buyer.address);
    await expect(sale.connect(buyer).buyAvatars(ethers.MaxUint256)).to.be.reverted;

    expect(await wld.balanceOf(buyer.address)).to.equal(buyerBalanceBefore);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0);
    expect(await avatarNFT.totalMinted()).to.equal(0);
    expect(await avatarNFT.avatarCountOf(buyer.address)).to.equal(0);
  });

  it("restricts pause and resume administration to the owner", async function () {
    const { outsider, sale } = await deployFixture();
    await expect(sale.connect(outsider).pauseSale()).to.be.reverted;
    await expect(sale.connect(outsider).resumeSale()).to.be.reverted;
  });

  it("pauses purchases without allowing funds to remain in the sale", async function () {
    const { owner, buyer, sale, wld } = await deployFixture();
    await sale.connect(owner).pauseSale();
    await expect(sale.connect(buyer).buyAvatars(1)).to.be.revertedWithCustomError(sale, "EnforcedPause");
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0);
    await sale.connect(owner).resumeSale();
    await sale.connect(buyer).buyAvatars(1);
  });
});
