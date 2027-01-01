const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatConsumables", function () {
  async function fixture() {
    const [owner, buyer, development, creator] = await ethers.getSigners();
    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const startTime = Math.floor((now + 2 * 86400 - 3 * 3600) / 86400) * 86400 + 15 * 3600 + 3 * 3600 + 100;
    await manager["createSeason(string,string,uint64,uint64)"]("Season 1", "S1", startTime, 15);
    await manager.setSeasonPrices(1, ethers.parseEther("1"), ethers.parseEther("2.5"), ethers.parseEther("0.05"), ethers.parseEther("0.05"));

    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await Land.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    await land.setSale(owner.address);
    await land.mintTo(buyer.address, 1);

    const Vault = await ethers.getContractFactory("MerklePrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    const Consumables = await ethers.getContractFactory("CombatConsumables");
    const consumables = await Consumables.deploy(
      owner.address, await wld.getAddress(), await land.getAddress(), await manager.getAddress(),
      await vault.getAddress(), development.address, creator.address, 1,
      ethers.parseEther("0.05"), ethers.parseEther("0.05"), 7250, 1250, 1000, 500
    );
    await vault.setSaleAuthorization(await consumables.getAddress(), true);
    await wld.mint(buyer.address, ethers.parseEther("10"));
    await wld.connect(buyer).approve(await consumables.getAddress(), ethers.MaxUint256);
    await ethers.provider.send("evm_setNextBlockTimestamp", [startTime + 10]);
    await ethers.provider.send("evm_mine", []);
    return { owner, buyer, development, creator, wld, manager, land, vault, consumables, startTime };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("rejects any revenue split other than the approved 72.5/12.5/10/5", async function () {
    const { owner, development, creator, wld, manager, land, vault, consumables } = await fixture();
    const Consumables = await ethers.getContractFactory("CombatConsumables");
    await expect(Consumables.deploy(
      owner.address, await wld.getAddress(), await land.getAddress(), await manager.getAddress(),
      await vault.getAddress(), development.address, creator.address, 1,
      ethers.parseEther("0.05"), ethers.parseEther("0.05"), 7000, 1500, 1000, 500
    )).to.be.revertedWithCustomError(consumables, "InvalidRevenueSplit");
  });

  it("sells shields and boosts at 0.05 WLD each with the approved 72.5/12.5/10/5 split", async function () {
    const { buyer, development, creator, wld, vault, consumables } = await fixture();
    await consumables.connect(buyer).buyShields(2);
    await consumables.connect(buyer).buyAttackBoosts(1);

    const total = ethers.parseEther("0.15");
    expect(await consumables.SHIELD_PRICE()).to.equal(ethers.parseEther("0.05"));
    expect(await consumables.ATTACK_BOOST_PRICE()).to.equal(ethers.parseEther("0.05"));
    expect(await consumables.PRIZE_BPS()).to.equal(7250n);
    expect(await consumables.DEVELOPMENT_BPS()).to.equal(1250n);
    expect(await consumables.CREATOR_BPS()).to.equal(1000n);
    expect(await consumables.LIQUIDITY_BPS()).to.equal(500n);
    expect(await consumables.shieldBalanceOf(buyer.address)).to.equal(2n);
    expect(await consumables.attackBoostBalanceOf(buyer.address)).to.equal(1n);
    expect(await vault.prizePool(1)).to.equal(total * 7250n / 10000n);
    expect(await wld.balanceOf(development.address)).to.equal(total * 1250n / 10000n);
    expect(await wld.balanceOf(creator.address)).to.equal(total * 1000n / 10000n);
    expect(await consumables.liquidityReserveAccrued()).to.equal(total * 500n / 10000n);
    expect(await wld.balanceOf(await consumables.getAddress())).to.equal(total * 500n / 10000n);
  });

  it("reports each shield and attack boost as a separate global sales unit", async function () {
    const { buyer, wld, consumables } = await fixture();
    const Recorder = await ethers.getContractFactory("MockGlobalLiquidityRecorder");
    const recorder = await Recorder.deploy(await wld.getAddress());
    await consumables.setLiquidityTreasury(await recorder.getAddress());
    await consumables.connect(buyer).buyShields(2);
    await consumables.connect(buyer).buyAttackBoosts(1);
    expect(await recorder.totalSalesUnits()).to.equal(3n);
    expect(await recorder.totalWldReceived()).to.equal(ethers.parseEther("0.0075"));
    expect(await wld.balanceOf(await consumables.getAddress())).to.equal(0n);
  });

  it("limits each parcel to two three-hour shield activations per Argentina calendar day", async function () {
    const { buyer, consumables, startTime } = await fixture();
    await consumables.connect(buyer).buyShields(3);

    await moveTo(startTime + 20);
    await expect(consumables.connect(buyer).activateShield(1))
      .to.be.revertedWithCustomError(consumables, "ShieldPhaseNotStarted");
    expect(await consumables.shieldBalanceOf(buyer.address)).to.equal(3n);

    const phaseTwoStart = startTime + 5 * 24 * 60 * 60;
    await moveTo(phaseTwoStart + 20);
    await expect(consumables.connect(buyer).activateShield(1)).to.emit(consumables, "ShieldActivated");
    expect(await consumables.isShieldActive(1)).to.equal(true);
    await expect(consumables.connect(buyer).activateShield(1))
      .to.be.revertedWithCustomError(consumables, "ShieldAlreadyActive");

    await moveTo(phaseTwoStart + 3 * 3600 + 30);
    await expect(consumables.connect(buyer).activateShield(1)).to.emit(consumables, "ShieldActivated");
    expect(await consumables.shieldBalanceOf(buyer.address)).to.equal(1n);

    await moveTo(phaseTwoStart + 6 * 3600 + 40);
    await expect(consumables.connect(buyer).activateShield(1))
      .to.be.revertedWithCustomError(consumables, "DailyShieldLimitReached");
    expect(await consumables.shieldBalanceOf(buyer.address)).to.equal(1n);
  });

  it("does not let a wallet activate a shield on another player's parcel", async function () {
    const { owner, buyer, consumables } = await fixture();
    await consumables.connect(buyer).buyShields(1);
    await expect(consumables.connect(owner).activateShield(1))
      .to.be.revertedWithCustomError(consumables, "NotLandOwner");
  });
});
