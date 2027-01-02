"use strict";

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { buildSeasonSnapshot } = require("../scripts/ranking-indexer");
const { independentlyRebuildSnapshot } = require("../scripts/audit-merkle-season");

describe("Merkle ranking end-to-end", function () {
  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("indexes finalized production, publishes the exact Merkle allocation and pays every proof", async function () {
    const [owner, playerA, playerB, playerC, sale, auditor] = await ethers.getSigners();

    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();

    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    await manager.createSeason("Merkle E2E", "ME2E", start, 15);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const FailingRanking = await ethers.getContractFactory("MockFailingRankingEngine");
    const failingRanking = await FailingRanking.deploy(await manager.getAddress(), 1, await token.getAddress());
    await manager.setSeasonRankingEngine(1, await failingRanking.getAddress());

    const Land = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await Land.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(playerA.address, 1);
    await minter.mint(playerA.address, 2);
    await minter.mint(playerB.address, 3);
    await minter.mint(playerC.address, 4);

    const Progression = await ethers.getContractFactory("LandProgression");
    const progression = await Progression.deploy(
      await land.getAddress(), await manager.getAddress(), await token.getAddress(), 1, owner.address, ethers.ZeroAddress
    );
    await manager.setSeasonModule(1, await progression.getAddress(), false, true);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, ethers.parseUnits("10", 18));
    await production.setLandProgression(await progression.getAddress());
    await progression.setProductionEngine(await production.getAddress());
    await manager.setSeasonModule(1, await production.getAddress(), true, false);

    const Vault = await ethers.getContractFactory("MerklePrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await manager.setSeasonClosureModules(1, await production.getAddress(), await vault.getAddress());
    await vault.setAuthorizedAuditor(1, auditor.address, true);

    await vault.setSaleAuthorization(sale.address, true);
    await wld.mint(sale.address, 1000);
    await wld.connect(sale).transfer(await vault.getAddress(), 1000);
    await vault.connect(sale).recordDeposit(1, 1000);

    await moveTo(Number(season.endTime) + 1);
    const preFinalizationSnapshotBlock = await ethers.provider.getBlockNumber();
    let productionBatches = 0;
    await expect(production.finalizeSeason(25))
      .to.emit(token, "RankingEngineSyncFailed")
      .and.to.emit(token, "ScoreAccrued");
    productionBatches++;
    while (!(await production.productionFinalized())) {
      if (++productionBatches > 10) throw new Error("Production finalization exceeded the test batch limit.");
      await production.finalizeSeason(25);
    }
    expect(await token.productionFinalized()).to.equal(true);
    let historicalSnapshotError;
    try {
      await buildSeasonSnapshot({
        provider: ethers.provider,
        seasonManagerAddress: await manager.getAddress(),
        seasonId: 1,
        fromBlock: 0,
        snapshotBlock: preFinalizationSnapshotBlock
      });
    } catch (error) {
      historicalSnapshotError = error;
    }
    expect(historicalSnapshotError?.message).to.include("Production must be finalized at the requested snapshot block.");
    expect(await token.rankingScoreOf(playerA.address)).to.equal(ethers.parseUnits("7200", 18));
    expect(await token.rankingScoreOf(playerB.address)).to.equal(ethers.parseUnits("3600", 18));
    expect(await token.rankingScoreOf(playerC.address)).to.equal(ethers.parseUnits("3600", 18));
    expect(await token.productionScoreOf(playerA.address)).to.equal(ethers.parseUnits("7200", 18));
    expect(await token.theftScoreOf(playerA.address)).to.equal(0n);
    expect(await token.validTheftCountOf(playerA.address)).to.equal(0n);
    expect(await token.lastScoreAccruedAt(playerA.address)).to.equal(season.endTime);

    const snapshot = await buildSeasonSnapshot({
      provider: ethers.provider,
      seasonManagerAddress: await manager.getAddress(),
      seasonId: 1,
      fromBlock: 0
    });
    expect(snapshot.winnerCount).to.equal(3);
    expect(snapshot.entries.map(entry => entry.score)).to.deep.equal([ethers.parseUnits("7200", 18).toString(), ethers.parseUnits("3600", 18).toString(), ethers.parseUnits("3600", 18).toString()]);
    expect(snapshot.entries.map(entry => entry.amount)).to.deep.equal(["469", "313", "218"]);
    expect(snapshot.totalAllocated).to.equal("1000");

    const independentSnapshot = await independentlyRebuildSnapshot({
      provider: ethers.provider,
      managerAddress: await manager.getAddress(),
      seasonId: 1n,
      deploymentBlock: 0,
      snapshotBlock: Number(snapshot.snapshotBlock)
    });
    expect(independentSnapshot.root).to.equal(snapshot.root);
    expect(independentSnapshot.winnerCount).to.equal(snapshot.winnerCount);
    expect(independentSnapshot.totalAllocated).to.equal(snapshot.totalAllocated);
    expect(independentSnapshot.entries.map(entry => entry.account.toLowerCase()))
      .to.deep.equal(snapshot.entries.map(entry => entry.account.toLowerCase()));
    expect(independentSnapshot.entries.map(entry => entry.amount))
      .to.deep.equal(snapshot.entries.map(entry => entry.amount));

    await vault.publishMerkleRoot(
      1,
      snapshot.root,
      snapshot.snapshotBlock,
      snapshot.winnerCount,
      BigInt(snapshot.totalAllocated)
    );
    expect(await vault.merkleRoot(1)).to.equal(snapshot.root);

    await vault.connect(auditor).setAuditCheck(1, 0, true);
    await vault.connect(auditor).setAuditCheck(1, 1, true);
    await vault.connect(auditor).setAuditCheck(1, 2, true);
    await moveTo(Number(await vault.publishedAt(1)) + 24 * 60 * 60);
    await vault.finalizeSeason(1);

    const players = new Map([
      [playerA.address.toLowerCase(), playerA],
      [playerB.address.toLowerCase(), playerB],
      [playerC.address.toLowerCase(), playerC]
    ]);
    // Each winner must burn season tokens equal to the exact score committed in the Merkle leaf.
    expect(await token.balanceOf(playerA.address)).to.equal(ethers.parseUnits("7200", 18));
    expect(await token.balanceOf(playerB.address)).to.equal(ethers.parseUnits("3600", 18));
    expect(await token.rankingScoreOf(playerA.address)).to.equal(ethers.parseUnits("7200", 18));
    expect(await token.rankingScoreOf(playerB.address)).to.equal(ethers.parseUnits("3600", 18));

    for (const entry of snapshot.entries) {
      const player = players.get(entry.account.toLowerCase());
      await expect(vault.connect(player).claimPrize(
        1,
        BigInt(entry.score),
        entry.rank,
        BigInt(entry.amount),
        entry.proof
      )).to.emit(vault, "PrizeClaimed").withArgs(
        1,
        player.address,
        BigInt(entry.amount),
        entry.rank
      );
    }

    expect(await wld.balanceOf(playerA.address)).to.equal(469n);
    expect(await token.balanceOf(playerA.address)).to.equal(0n);
    expect(await token.balanceOf(playerB.address)).to.equal(0n);
    expect(await token.balanceOf(playerC.address)).to.equal(0n);
    expect(await wld.balanceOf(playerB.address)).to.equal(313n);
    expect(await wld.balanceOf(playerC.address)).to.equal(218n);
    expect(await vault.claimedAmount(1)).to.equal(1000n);
    expect(await vault.totalAccounted()).to.equal(0n);
  });
});
