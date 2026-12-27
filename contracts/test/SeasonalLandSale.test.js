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
    const season = await manager.seasons(1);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 30);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, [2000, 1500, 1000, 800, 700, 600, 500, 400, 300, 200, ...Array(10).fill(150), ...Array(10).fill(50)]);

    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    expect(await land.name()).to.equal("WORLD COLONIES PLOT S1");
    expect(await land.symbol()).to.equal("PLOT-S1");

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
    await manager.setSeasonLandNFT(1, await land.getAddress());
    await manager.openLandSales(1);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime)]);
    await ethers.provider.send("evm_mine", []);
    await wld.mint(buyer.address, ethers.parseUnits("100", 18));
    await wld.connect(buyer).approve(await sale.getAddress(), ethers.MaxUint256);

    return { owner, buyer, development, creator, outsider, wld, manager, ranking, vault, land, sale, price };
  }

  it("keeps parcel sales open after day seven and closes them at the exact season end", async function () {
    const { owner, buyer, manager, sale } = await deployFixture();
    await sale.connect(owner).startSale();
    const season = await manager.seasons(1);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) + 8 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);
    await sale.connect(buyer).buyLand(10);

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.endTime)]);
    await ethers.provider.send("evm_mine", []);
    expect(await manager.isLandSalesWindowOpen(1)).to.equal(false);
    await expect(sale.connect(buyer).buyLand(11))
      .to.be.revertedWithCustomError(sale, "SaleWindowClosed");
  });

  it("blocks stale sale-owner controls after manager ownership changes", async function () {
    const { owner, outsider, manager, sale } = await deployFixture();
    await manager.transferOwnership(outsider.address);
    await expect(sale.connect(owner).pauseSale())
      .to.be.revertedWithCustomError(sale, "AdminOwnerMismatch");
    await sale.transferOwnership(outsider.address);
    await sale.connect(outsider).pauseSale();
    expect(await sale.paused()).to.equal(true);
  });

  it("splits every purchase 75/15/10, records the season pool and mints the selected parcel", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();

    await expect(sale.connect(buyer).buyLand(1)).to.be.revertedWithCustomError(sale, "SaleNotStarted");
    await sale.connect(owner).startSale();

    const prizeAmount = price * 7500n / 10000n;
    const developmentAmount = price * 1500n / 10000n;
    const creatorAmount = price - prizeAmount - developmentAmount;

    expect(await sale.connect(buyer).buyLand.staticCall(1)).to.equal(1);
    await expect(sale.connect(buyer).buyLand(1))
      .to.emit(sale, "LandPurchased")
      .withArgs(buyer.address, 1, 1, price, prizeAmount, developmentAmount, creatorAmount);

    expect(await land.ownerOf(1)).to.equal(buyer.address);
    expect(await land.existingLandIdsLength()).to.equal(1n);
    expect(await land.existingLandIdAt(0)).to.equal(1n);
    const metadata = JSON.parse(Buffer.from((await land.tokenURI(1)).split(",")[1], "base64").toString("utf8"));
    expect(metadata.name).to.equal("PLOT S1 00001");
    expect(metadata.attributes[0].value).to.equal(1);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prizeAmount);
    expect(await vault.prizePool(1)).to.equal(prizeAmount);
    expect(await wld.balanceOf(development.address)).to.equal(developmentAmount);
    expect(await wld.balanceOf(creator.address)).to.equal(creatorAmount);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0);
  });

  it("buys 50 parcels in one transaction with one 75/15/10 split and indexes all 50", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();
    await sale.connect(owner).startSale();
    const ids = Array.from({ length: 50 }, (_, i) => i + 1);
    const total = price * 50n;
    await wld.mint(buyer.address, total);
    const singlePurchaseGas = await sale.connect(buyer).buyLand.estimateGas(100);
    const batchPurchaseGas = await sale.connect(buyer).buyLands.estimateGas(ids);
    expect(batchPurchaseGas).to.be.lt(singlePurchaseGas * 50n);
    const prize = total * 7500n / 10000n;
    const dev = total * 1500n / 10000n;
    const creatorShare = total - prize - dev;

    const tx = await sale.connect(buyer).buyLands(ids);
    const receipt = await tx.wait();
    expect(receipt.logs.length).to.be.greaterThan(50);
    expect(await land.totalMinted()).to.equal(50n);
    expect(await land.existingLandIdsLength()).to.equal(50n);
    for (let i = 0; i < 50; i++) {
      expect(await land.ownerOf(i + 1)).to.equal(buyer.address);
      expect(await land.existingLandIdAt(i)).to.equal(BigInt(i + 1));
    }
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize);
    expect(await vault.prizePool(1)).to.equal(prize);
    expect(await wld.balanceOf(development.address)).to.equal(dev);
    expect(await wld.balanceOf(creator.address)).to.equal(creatorShare);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0n);
    expect(receipt.gasUsed).to.be.gt(0n);
  });

  it("buys the maximum 100 parcels atomically, splits funds, and delivers every seasonal NFT", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();
    await sale.connect(owner).startSale();
    const ids = Array.from({ length: 100 }, (_, i) => i + 1);
    const total = price * 100n;
    const buyCalldata = sale.interface.encodeFunctionData("buyLands", [ids]);
    const approveCalldata = wld.interface.encodeFunctionData("approve", [await sale.getAddress(), total]);
    expect((buyCalldata.length - 2) / 2).to.equal(3268);
    expect((approveCalldata.length - 2) / 2).to.equal(68);
    expect((buyCalldata.length + approveCalldata.length - 4) / 2).to.equal(3336);
    expect([...sale.interface.decodeFunctionData("buyLands", buyCalldata)[0]]).to.deep.equal(ids.map(BigInt));
    await wld.mint(buyer.address, total);
    const estimatedGas = await sale.connect(buyer).buyLands.estimateGas(ids);
    expect(estimatedGas).to.be.gt(0n);

    const prize = total * 7500n / 10000n;
    const dev = total * 1500n / 10000n;
    const creatorShare = total - prize - dev;
    const tx = await sale.connect(buyer).buyLands(ids);
    const receipt = await tx.wait();

    expect(await land.totalMinted()).to.equal(100n);
    expect(await land.existingLandIdsLength()).to.equal(100n);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize);
    expect(await vault.prizePool(1)).to.equal(prize);
    expect(await wld.balanceOf(development.address)).to.equal(dev);
    expect(await wld.balanceOf(creator.address)).to.equal(creatorShare);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0n);

    for (let i = 0; i < 100; i++) {
      const landId = BigInt(i + 1);
      expect(await land.ownerOf(landId)).to.equal(buyer.address);
      expect(await land.existingLandIdAt(i)).to.equal(landId);
      expect(await land.tokenURI(landId)).to.match(/^data:application\/json;base64,/);
    }
    const saleEvents = receipt.logs.flatMap(log => {
      try { const parsed = sale.interface.parseLog(log); return parsed ? [parsed] : []; }
      catch { return []; }
    });
    const perLandEvents = saleEvents.filter(event => event.name === "LandPurchased");
    const batchEvents = saleEvents.filter(event => event.name === "LandsPurchased");
    expect(perLandEvents).to.have.length(100);
    expect(batchEvents).to.have.length(1);
    expect(batchEvents[0].args.buyer).to.equal(buyer.address);
    expect(batchEvents[0].args.quantity).to.equal(100n);
    expect(batchEvents[0].args.totalPaid).to.equal(total);
    expect(receipt.gasUsed).to.be.gt(0n);
    expect(receipt.gasUsed).to.be.lte(estimatedGas);
    console.log("100-parcel local gasUsed:", receipt.gasUsed.toString(), "estimatedGas:", estimatedGas.toString());
  });

  it("benchmarks local buyLands gas and calldata for subsidy-sized batches", async function () {
    const measurements = [];
    for (const size of [1, 25, 26, 50, 100]) {
      const { owner, buyer, wld, land, sale, price } = await deployFixture();
      await sale.connect(owner).startSale();
      const ids = Array.from({ length: size }, (_, i) => i + 1);
      const total = price * BigInt(size);
      await wld.mint(buyer.address, total);
      const buyCalldata = sale.interface.encodeFunctionData("buyLands", [ids]);
      const approveCalldata = wld.interface.encodeFunctionData("approve", [await sale.getAddress(), total]);
      const estimatedGas = await sale.connect(buyer).buyLands.estimateGas(ids);
      const tx = await sale.connect(buyer).buyLands(ids);
      const receipt = await tx.wait();
      expect(receipt.gasUsed).to.be.gt(0n);
      expect(receipt.gasUsed).to.be.lte(estimatedGas);
      expect(await land.totalMinted()).to.equal(BigInt(size));
      for (let i = 0; i < size; i++) {
        expect(await land.ownerOf(i + 1)).to.equal(buyer.address);
      }
      measurements.push({
        parcels: size,
        buyCalldataBytes: (buyCalldata.length - 2) / 2,
        approveCalldataBytes: (approveCalldata.length - 2) / 2,
        combinedRawCalldataBytes: (buyCalldata.length + approveCalldata.length - 4) / 2,
        gasUsed: receipt.gasUsed.toString(),
        estimatedGas: estimatedGas.toString()
      });
    }
    console.log("Local World App batch-size comparison (contract call only; no paymaster/UserOperation):", JSON.stringify(measurements));
  });

  it("keeps map-selected purchases and adds automatic sequential batch purchases without changing sale events", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();
    await sale.connect(owner).startSale();

    // The map path remains able to purchase a specific parcel.
    await sale.connect(buyer).buyLand(7);
    expect(await land.ownerOf(7)).to.equal(buyer.address);

    // The Parcels section can buy a lot without sending parcel IDs.
    const quantity = 3;
    const total = price * BigInt(quantity);
    await wld.mint(buyer.address, total);
    const tx = await sale.connect(buyer).buyAvailableLands(quantity);
    const receipt = await tx.wait();

    expect(await land.ownerOf(1)).to.equal(buyer.address);
    expect(await land.ownerOf(2)).to.equal(buyer.address);
    expect(await land.ownerOf(3)).to.equal(buyer.address);
    expect(await land.ownerOf(7)).to.equal(buyer.address);
    expect(await sale.nextAvailableLandId()).to.equal(4n);

    const saleEvents = receipt.logs.flatMap(log => {
      try { const parsed = sale.interface.parseLog(log); return parsed ? [parsed] : []; }
      catch { return []; }
    });
    expect(saleEvents.filter(event => event.name === "LandPurchased")).to.have.length(3);
    expect(saleEvents.filter(event => event.name === "LandsPurchased")).to.have.length(1);

    const prize = total * 7500n / 10000n;
    const dev = total * 1500n / 10000n;
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize + (price * 7500n / 10000n));
    expect(await vault.prizePool(1)).to.equal(prize + (price * 7500n / 10000n));
    expect(await wld.balanceOf(development.address)).to.equal(dev + (price * 1500n / 10000n));
    expect(await wld.balanceOf(creator.address)).to.equal((total - prize - dev) + (price - (price * 7500n / 10000n) - (price * 1500n / 10000n)));
  });

  it("rejects duplicate IDs and invalid batch sizes without charging or minting", async function () {
    const { owner, buyer, wld, land, sale, price } = await deployFixture();
    await sale.connect(owner).startSale();
    await expect(sale.connect(buyer).buyLands([]))
      .to.be.revertedWithCustomError(sale, "InvalidBatchSize");
    await expect(sale.connect(buyer).buyLands([1, 1]))
      .to.be.revertedWithCustomError(sale, "ParcelAlreadySold");
    await expect(sale.connect(buyer).buyLands(Array.from({ length: 101 }, (_, i) => i + 1)))
      .to.be.revertedWithCustomError(sale, "InvalidBatchSize");
    expect(await land.totalMinted()).to.equal(0n);
    expect(await wld.balanceOf(buyer.address)).to.equal(ethers.parseUnits("100", 18));
    expect(await sale.landPrice()).to.equal(price);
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
    await land.configureSeasonIdentity(1);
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
    await expect(sale.connect(buyer).buyLand(1))
      .to.be.revertedWithCustomError(sale, "InvalidPrizeSeason");
  });

  it("allows purchases only from the 1–16,500 sale range", async function () {
    const { owner, buyer, outsider, land, sale } = await deployFixture();
    await sale.connect(owner).startSale();
    await sale.connect(buyer).buyLand(16500);
    expect(await land.ownerOf(16500)).to.equal(buyer.address);
    expect(await land.totalMinted()).to.equal(1);
    await expect(sale.connect(outsider).buyLand(16500)).to.be.revertedWithCustomError(sale, "ParcelAlreadySold");
    await expect(sale.connect(outsider).buyLand(16501)).to.be.revertedWithCustomError(sale, "InvalidLandId");
    await expect(sale.connect(outsider).buyLand(18000)).to.be.revertedWithCustomError(sale, "InvalidLandId");
  });

  it("restricts NFT sale minting to IDs 1–16,500 even if the sale is misconfigured", async function () {
    const [owner, buyer, outsider] = await ethers.getSigners();
    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    await land.setSale(owner.address);

    await expect(land.connect(outsider).mintTo(outsider.address, 1))
      .to.be.revertedWithCustomError(land, "OnlySale");
    await expect(land.mintTo(buyer.address, 16501))
      .to.be.revertedWithCustomError(land, "InvalidLandId");
    await expect(land.mintTo(buyer.address, 18000))
      .to.be.revertedWithCustomError(land, "InvalidLandId");

    await land.mintTo(buyer.address, 16500);
    expect(await land.ownerOf(16500)).to.equal(buyer.address);
  });

  it("indexes only minted parcel IDs once and keeps the visible ID local to its season", async function () {
    const { owner, buyer, land, sale } = await deployFixture();
    await sale.connect(owner).startSale();
    await sale.connect(buyer).buyLand(1);
    await sale.connect(buyer).buyLand(16500);
    expect(await land.existingLandIdsLength()).to.equal(2n);
    expect(await land.existingLandIdAt(0)).to.equal(1n);
    expect(await land.existingLandIdAt(1)).to.equal(16500n);
    expect(await land.highestMintedLandId()).to.equal(16500n);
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
    await expect(sale.connect(buyer).buyLand(1)).to.be.revertedWithCustomError(sale, "EnforcedPause");
    await sale.connect(owner).resumeSale();
    await sale.connect(buyer).buyLand(1);
  });

  it("makes parcels soulbound: transfers and approvals are permanently disabled", async function () {
    const { owner, buyer, outsider, land, sale } = await deployFixture();
    await sale.connect(owner).startSale();
    await sale.connect(buyer).buyLand(1);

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
