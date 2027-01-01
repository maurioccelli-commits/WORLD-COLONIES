const { expect } = require("chai");
const { ethers } = require("hardhat");

const APPROVED_PRIZE_SCHEDULE_BPS = [1500, 1000, 700, 500, 400, 350, 300, 250, 200, 150, ...Array(20).fill(100), ...Array(20).fill(50), ...Array(50).fill(33)];

describe("Seasonal land sale", function () {
  async function deployFixture(options = {}) {
    const [owner, buyer, development, creator, outsider] = await ethers.getSigners();

    const MockWLD = await ethers.getContractFactory("MockWLD");
    const wld = await MockWLD.deploy();

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Season 1", "S1", now + (options.startDelay ?? 1000), 15);
    // This fixture explicitly selects a 10 WLD test price; production has no preset price.
    const price = options.landPrice ?? ethers.parseUnits("10", 18);
    await manager.setSeasonPrices(1, price, ethers.parseUnits("2.5", 18), ethers.parseUnits("0.05", 18), ethers.parseUnits("0.05", 18));
    const season = await manager.seasons(1);

    const Ranking = await ethers.getContractFactory("RankingEngine");
    const ranking = await Ranking.deploy(await manager.getAddress(), 1, 100);
    await manager.setSeasonRankingEngine(1, await ranking.getAddress());

    const Vault = await ethers.getContractFactory("PrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await vault.setRankingEngine(1, await ranking.getAddress());
    await vault.setPrizeSchedule(1, APPROVED_PRIZE_SCHEDULE_BPS);

    const LandNFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await LandNFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    expect(await land.name()).to.equal("WORLD COLONIES PLOT S1");
    expect(await land.symbol()).to.equal("PLOT-S1");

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
    // This fixture explicitly chooses a three-day presale; production has no fixed default.
    await manager.setSeasonLandPresaleDuration(1, 3 * 24 * 60 * 60);
    await manager.openLandSales(1);
    if (options.startAtSeasonStart !== false) {
      await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime)]);
      await ethers.provider.send("evm_mine", []);
    }
    await wld.mint(buyer.address, ethers.parseUnits("100", 18));
    await wld.connect(buyer).approve(await sale.getAddress(), ethers.MaxUint256);

    return { owner, buyer, development, creator, outsider, wld, manager, ranking, vault, land, sale, price };
  }

  it("sells parcels during the three-day presale before the season starts", async function () {
    const { buyer, manager, land, sale } = await deployFixture({
      startDelay: 5 * 24 * 60 * 60,
      startAtSeasonStart: false
    });
    const season = await manager.seasons(1);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) - 3 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);

    expect(await manager.isLandSalesWindowOpen(1)).to.equal(true);
    await sale.startSale();
    await sale.connect(buyer).buyLand(1);
    expect(await land.ownerOf(1)).to.equal(buyer.address);
  });

  it("forwards parcel liquidity only after ten sales, not for each individual purchase", async function () {
    const { buyer, wld, vault, sale, price } = await deployFixture();
    await sale.setLiquidityTreasury(await vault.getAddress());
    await sale.startSale();
    const liquidity = price * 500n / 10000n;
    const prize = price * 7250n / 10000n;

    await sale.connect(buyer).buyLand(1);
    expect(await sale.liquidityReserveAccrued()).to.equal(liquidity);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize);
    expect(await sale.parcelSalesSinceLiquidityBatch()).to.equal(1n);

    for (let landId = 2; landId <= 10; landId++) await sale.connect(buyer).buyLand(landId);
    expect(await sale.liquidityReserveAccrued()).to.equal(0n);
    expect(await sale.parcelSalesSinceLiquidityBatch()).to.equal(0n);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize * 10n + liquidity * 10n);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(0n);
  });

  it("flushes the partial parcel-liquidity remainder once the three-day presale closes", async function () {
    const { buyer, wld, vault, manager, sale, price } = await deployFixture({
      startDelay: 5 * 24 * 60 * 60,
      startAtSeasonStart: false
    });
    const season = await manager.seasons(1);
    await sale.setLiquidityTreasury(await vault.getAddress());
    await sale.startSale();
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime) - 3 * 24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
    await sale.connect(buyer).buyLand(1);

    const liquidity = price * 500n / 10000n;
    const prize = price * 7250n / 10000n;
    expect(await sale.liquidityReserveAccrued()).to.equal(liquidity);
    await expect(sale.flushLiquidityReserve()).to.be.revertedWithCustomError(sale, "LiquidityBatchNotReady");

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.startTime)]);
    await ethers.provider.send("evm_mine", []);
    await sale.flushLiquidityReserve();
    expect(await sale.liquidityReserveAccrued()).to.equal(0n);
    expect(await sale.parcelSalesSinceLiquidityBatch()).to.equal(0n);
    expect(await sale.presaleRemainderFlushed()).to.equal(true);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize + liquidity);
  });

  it("holds post-presale partial batches until ten sales or final season settlement", async function () {
    const { buyer, wld, vault, manager, sale, price } = await deployFixture();
    const season = await manager.seasons(1);
    await sale.setLiquidityTreasury(await vault.getAddress());
    await sale.startSale();

    await sale.connect(buyer).buyLand(1);
    const liquidity = price * 500n / 10000n;
    await sale.flushLiquidityReserve(); // Flushes the presale remainder at startTime.
    expect(await sale.presaleRemainderFlushed()).to.equal(true);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(price * 7250n / 10000n + liquidity);

    await sale.connect(buyer).buyLand(2);
    expect(await sale.liquidityReserveAccrued()).to.equal(liquidity);
    await expect(sale.flushLiquidityReserve()).to.be.revertedWithCustomError(sale, "LiquidityBatchNotReady");

    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(season.endTime)]);
    await ethers.provider.send("evm_mine", []);
    await sale.flushLiquidityReserve();
    expect(await sale.liquidityReserveAccrued()).to.equal(0n);
    expect(await sale.parcelSalesSinceLiquidityBatch()).to.equal(0n);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(price * 7250n / 10000n * 2n + liquidity * 2n);
  });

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

  it("splits every purchase 72.5/12.5/10/5, records the season pool and mints the selected parcel", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();

    await expect(sale.connect(buyer).buyLand(1)).to.be.revertedWithCustomError(sale, "SaleNotStarted");
    await sale.connect(owner).startSale();

    const prizeAmount = price * 7250n / 10000n;
    const developmentAmount = price * 1250n / 10000n;
    const liquidityAmount = price * 500n / 10000n;
    const creatorAmount = price - prizeAmount - developmentAmount - liquidityAmount;

    expect(await sale.connect(buyer).buyLand.staticCall(1)).to.equal(1);
    const unitaryReceipt = await (await sale.connect(buyer).buyLand(1)).wait();
    const unitaryEvents = unitaryReceipt.logs.flatMap(log => {
      try { const parsed = sale.interface.parseLog(log); return parsed ? [parsed] : []; }
      catch { return []; }
    });
    expect(unitaryEvents.filter(event => event.name === "LandPurchased")).to.have.length(1);
    expect(unitaryEvents.filter(event => event.name === "LandsPurchased")).to.have.length(0);
    expect(unitaryEvents[0].args).to.deep.equal([
      buyer.address, 1n, 1n, price, prizeAmount, developmentAmount, liquidityAmount, creatorAmount
    ]);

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
    expect(await sale.liquidityReserveAccrued()).to.equal(liquidityAmount);
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(liquidityAmount);
  });

  it("does not emit the batch summary when automatic quantity is exactly one", async function () {
    const { owner, buyer, land, sale } = await deployFixture();
    await sale.connect(owner).startSale();
    const receipt = await (await sale.connect(buyer).buyAvailableLands(1)).wait();
    const events = receipt.logs.flatMap(log => {
      try { const parsed = sale.interface.parseLog(log); return parsed ? [parsed] : []; }
      catch { return []; }
    });
    expect(events.filter(event => event.name === "LandPurchased")).to.have.length(1);
    expect(events.filter(event => event.name === "LandsPurchased")).to.have.length(0);
    expect(await land.ownerOf(1)).to.equal(buyer.address);
  });

  it("buys up to 100 automatically assigned parcels atomically from the Parcels section", async function () {
    const { owner, buyer, development, creator, wld, vault, land, sale, price } = await deployFixture();
    await sale.connect(owner).startSale();
    await sale.connect(buyer).buyLand(7); // Map purchase is always one selected parcel.
    const quantity = 100;
    const total = price * BigInt(quantity);
    await wld.mint(buyer.address, total);
    const calldata = sale.interface.encodeFunctionData("buyAvailableLands", [quantity]);
    expect((calldata.length - 2) / 2).to.equal(36);
    const estimatedGas = await sale.connect(buyer).buyAvailableLands.estimateGas(quantity);
    const tx = await sale.connect(buyer).buyAvailableLands(quantity);
    const receipt = await tx.wait();
    expect(receipt.gasUsed).to.be.gt(0n);
    expect(receipt.gasUsed).to.be.lte(estimatedGas);
    expect(await land.totalMinted()).to.equal(101n);
    expect(await land.ownerOf(7)).to.equal(buyer.address);
    for (let i = 1; i <= 100; i++) expect(await land.ownerOf(i)).to.equal(buyer.address);
    const prize=total*7250n/10000n,dev=total*1250n/10000n,liquidity=total*500n/10000n,creatorShare=total-prize-dev-liquidity;
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize+price*7250n/10000n);
    expect(await vault.prizePool(1)).to.equal(prize+price*7250n/10000n);
    expect(await wld.balanceOf(development.address)).to.equal(dev+price*1250n/10000n);
    expect(await wld.balanceOf(creator.address)).to.equal(creatorShare+price-price*7250n/10000n-price*1250n/10000n-price*500n/10000n);
    const events=receipt.logs.flatMap(log=>{try{const parsed=sale.interface.parseLog(log);return parsed?[parsed]:[]}catch{return[]}});
    expect(events.filter(event=>event.name==="LandPurchased")).to.have.length(100);
    expect(events.filter(event=>event.name==="LandsPurchased")).to.have.length(1);
  });

  it("runs the full 1/5/10/25/50/100 parcel matrix at a low-cost 0.001 WLD test-season price", async function () {
    const testUnitPrice = ethers.parseUnits("0.001", 18);
    const { owner, buyer, wld, vault, land, sale } = await deployFixture({ landPrice: testUnitPrice });
    expect(await sale.landPrice()).to.equal(testUnitPrice);
    await sale.connect(owner).startSale();

    let expectedMinted = 0n;
    let expectedPrizePool = 0n;
    for (const quantity of [1, 5, 10, 25, 50, 100]) {
      const total = testUnitPrice * BigInt(quantity);
      const balanceBefore = await wld.balanceOf(buyer.address);
      const receipt = await (await sale.connect(buyer).buyAvailableLands(quantity)).wait();
      expect(receipt.status).to.equal(1);
      expect(await wld.balanceOf(buyer.address)).to.equal(balanceBefore - total);
      expectedMinted += BigInt(quantity);
      expectedPrizePool += total * 7250n / 10000n;
      expect(await land.totalMinted()).to.equal(expectedMinted);
      expect(await vault.prizePool(1)).to.equal(expectedPrizePool);

      const events = receipt.logs.flatMap(log => {
        try { const parsed = sale.interface.parseLog(log); return parsed ? [parsed] : []; }
        catch { return []; }
      });
      expect(events.filter(event => event.name === "LandPurchased")).to.have.length(quantity);
      const summary = events.filter(event => event.name === "LandsPurchased");
      if (quantity === 1) {
        expect(summary).to.have.length(0);
      } else {
        expect(summary).to.have.length(1);
        expect(summary[0].args.quantity).to.equal(BigInt(quantity));
        expect(summary[0].args.totalPaid).to.equal(total);
      }
    }

    expect(expectedMinted).to.equal(191n);
    expect(await land.ownerOf(1)).to.equal(buyer.address);
    expect(await land.ownerOf(191)).to.equal(buyer.address);
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(expectedPrizePool);
  });

  it("benchmarks automatic batch calldata and gas for 1, 25, 50 and 100 parcels", async function () {
    const measurements=[];
    for(const size of [1,25,50,100]){
      const {owner,buyer,wld,land,sale,price}=await deployFixture();
      await sale.connect(owner).startSale();
      const total=price*BigInt(size);
      await wld.mint(buyer.address,total);
      const data=sale.interface.encodeFunctionData("buyAvailableLands",[size]);
      const gas=await sale.connect(buyer).buyAvailableLands.estimateGas(size);
      const receipt=await (await sale.connect(buyer).buyAvailableLands(size)).wait();
      expect(receipt.gasUsed).to.be.gt(0n);
      expect(receipt.gasUsed).to.be.lte(gas);
      expect(await land.totalMinted()).to.equal(BigInt(size));
      measurements.push({parcels:size,calldataBytes:(data.length-2)/2,gasUsed:receipt.gasUsed.toString(),estimatedGas:gas.toString()});
    }
    console.log("Automatic parcel batch gas:",JSON.stringify(measurements));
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

    const prize = total * 7250n / 10000n;
    const dev = total * 1250n / 10000n;
    const liquidity = total * 500n / 10000n;
    expect(await wld.balanceOf(await vault.getAddress())).to.equal(prize + (price * 7250n / 10000n));
    expect(await vault.prizePool(1)).to.equal(prize + (price * 7250n / 10000n));
    expect(await wld.balanceOf(development.address)).to.equal(dev + (price * 1250n / 10000n));
    expect(await wld.balanceOf(creator.address)).to.equal((total - prize - dev - liquidity) + (price - (price * 7250n / 10000n) - (price * 1250n / 10000n) - (price * 500n / 10000n)));
    expect(await sale.liquidityReserveAccrued()).to.equal(liquidity + (price * 500n / 10000n));
    expect(await wld.balanceOf(await sale.getAddress())).to.equal(liquidity + (price * 500n / 10000n));
  });

  it("rejects invalid automatic batch sizes without charging or minting", async function () {
    const { owner, buyer, wld, land, sale, price } = await deployFixture();
    await sale.connect(owner).startSale();
    await expect(sale.connect(buyer).buyAvailableLands(0))
      .to.be.revertedWithCustomError(sale, "InvalidBatchSize");
    await expect(sale.connect(buyer).buyAvailableLands(101))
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
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Configured but unopened", "CUO", now + 1000, 15);
    await manager.setSeasonPrices(1, ethers.parseEther("10"), ethers.parseEther("2.5"), ethers.parseEther("0.05"), ethers.parseEther("0.05"));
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

  it("tracks remaining public sale inventory independently from the 18,000 global NFT cap", async function () {
    const { owner, buyer, land, sale } = await deployFixture();
    await sale.connect(owner).startSale();

    expect(await land.MAX_LANDS()).to.equal(18_000n);
    expect(await sale.saleParcelsRemaining()).to.equal(16_500n);

    await sale.connect(buyer).buyLand(16_500);
    expect(await sale.saleParcelsRemaining()).to.equal(16_499n);

    await sale.connect(buyer).buyAvailableLands(2);
    expect(await sale.saleParcelsRemaining()).to.equal(16_497n);
    expect(await land.totalMinted()).to.equal(3n);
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
