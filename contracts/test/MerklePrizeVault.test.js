const { expect } = require("chai");
const { ethers } = require("hardhat");
const { leafHash } = require("../scripts/ranking-indexer");
describe("MerklePrizeVault", function () {
  async function fixture() {
    const [owner, player, sale, outsider] = await ethers.getSigners();
    const WLD = await ethers.getContractFactory("MockWLD");
    const wld = await WLD.deploy();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const start = now + 100;
    await manager.createSeason("Merkle Season", "MS", start, 15);
    const season = await manager.seasons(1);
    const token = await ethers.getContractAt("SeasonToken", season.token);

    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const land = await NFT.deploy(owner.address);
    await land.configureSeasonIdentity(1);
    const Minter = await ethers.getContractFactory("MockLandMinter");
    const minter = await Minter.deploy(await land.getAddress());
    await land.setSale(await minter.getAddress());
    await minter.mint(player.address, 1);

    const Production = await ethers.getContractFactory("ProductionEngine");
    const production = await Production.deploy(await land.getAddress(), await manager.getAddress(), 1, 10);
    await manager.setSeasonModule(1, await production.getAddress(), true, true);

    const Vault = await ethers.getContractFactory("MerklePrizeVault");
    const vault = await Vault.deploy(owner.address, await wld.getAddress(), await manager.getAddress());
    await manager.setSeasonClosureModules(1, await production.getAddress(), await vault.getAddress());
    await vault.setSaleAuthorization(sale.address, true);
    await wld.mint(sale.address, 1000);
    await wld.connect(sale).transfer(await vault.getAddress(), 1000);
    await vault.connect(sale).recordDeposit(1, 1000);

    return { owner, player, sale, outsider, wld, manager, token, land, production, vault, start, season };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  async function mintAndFinalizeProduction(production, token, player, extraRecipient, extraAmount = 0) {
    const address = await production.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [address]);
    await ethers.provider.send("hardhat_setBalance", [address, ethers.toBeHex(ethers.parseEther("1"))]);
    const signer = await ethers.getSigner(address);
    await token.connect(signer).mintEligibleForProduction(player, 100);
    if (extraRecipient && extraAmount > 0) await token.connect(signer).mintEligibleForProduction(extraRecipient, extraAmount);
    await token.connect(signer).markProductionFinalized();
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [address]);
  }

  async function approveAudit(vault, seasonId) {
    const auditor = (await ethers.getSigners())[3];
    await vault.setAuthorizedAuditor(seasonId, auditor.address, true);
    for (const checkId of [0, 1, 2]) await vault.connect(auditor).setAuditCheck(seasonId, checkId, true);
  }

  async function finalizeAfterAudit(vault, seasonId, signer = vault) {
    await signer.finalizeSeason(seasonId);
  }

  it("rejects Merkle roots that exceed the approved top-100 winner limit", async function () {
    const { player, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const root = ethers.keccak256(ethers.toUtf8Bytes("invalid top-101 root"));
    await expect(vault.publishMerkleRoot(1, root, snapshotBlock, 101, 1000))
      .to.be.revertedWithCustomError(vault, "InvalidWinnerCount");
    expect(await vault.rootPublished(1)).to.equal(false);
    expect(await vault.winnerCount(1)).to.equal(0n);
  });

  it("publishes the external Merkle root even when the auxiliary Ranking module is paused", async function () {
    const { player, manager, token, production, vault, start, season } = await fixture();
    await manager.setModuleState(1, 5, 1, ethers.id("RankingEngine is auxiliary"));
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await expect(vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000))
      .to.emit(vault, "MerkleRootPublished");
    expect(await vault.rootPublished(1)).to.equal(true);
  });

  it("allows a revocable finalizer key to publish roots but not administer the vault", async function () {
    const { owner, player, outsider, token, production, vault, start, season } = await fixture();
    await vault.setAuthorizedFinalizer(1, outsider.address, true);
    expect(await vault.authorizedFinalizers(1, outsider.address)).to.equal(true);
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await expect(vault.connect(outsider).publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000))
      .to.emit(vault, "MerkleRootPublished");
    await expect(vault.connect(outsider).setAuthorizedFinalizer(1, player.address, true))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(outsider.address);
    await vault.cancelMerkleRoot(1);
    expect(await vault.rootPublished(1)).to.equal(false);
    await vault.setAuthorizedFinalizer(1, outsider.address, false);
    await expect(vault.connect(outsider).publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedFinalizer");
    expect(await vault.authorizedFinalizers(1, outsider.address)).to.equal(false);
  });

  it("publishes a Merkle root and atomically burns token de temporada equal to the accrued score", async function () {
    const { player, outsider, wld, manager, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address, outsider.address, 50);
    await token.connect(outsider).transfer(player.address, 50);
    expect(await token.balanceOf(player.address)).to.equal(150n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);
    await moveTo(Number(season.endTime));

    const snapshotBlock = await ethers.provider.getBlockNumber();
    const amount = 1000n;
    const leaf = leafHash(1,snapshotBlock,player.address,100,1,amount);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, amount);
    expect(await vault.rootPublished(1)).to.equal(true);
    expect(await vault.seasonFinalized(1)).to.equal(false);
    await token.connect(player).transfer(outsider.address, 25);
    expect(await token.balanceOf(player.address)).to.equal(125n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);

    await approveAudit(vault, 1);
    await finalizeAfterAudit(vault, 1);
    expect(await vault.seasonFinalized(1)).to.equal(true);
    await expect(token.connect(player).burnForPrize(player.address, 100))
      .to.be.revertedWithCustomError(token, "OnlyPrizeVault");

    expect(await token.balanceOf(player.address)).to.equal(125n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);

    await expect(vault.connect(player).claimPrize(1, 100, 1, amount, []))
      .to.emit(token, "PrizeTokenBurned").withArgs(player.address, 100n)
      .and.to.emit(vault, "PrizeClaimed").withArgs(1, player.address, amount, 1);
    expect(await wld.balanceOf(player.address)).to.equal(amount);
    expect(await token.balanceOf(player.address)).to.equal(25n);
    expect(await token.eligibleBalanceOf(player.address)).to.equal(0n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);
    expect(await vault.totalAccounted()).to.equal(0);
    await expect(vault.connect(player).claimPrize(1, 100, 1, amount, []))
      .to.be.revertedWithCustomError(vault, "AlreadyClaimed");
  });

  it("reverts the token de temporada burn and claim accounting if the WLD payout fails", async function () {
    const { player, wld, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);
    await approveAudit(vault, 1);
    await finalizeAfterAudit(vault, 1);

    await wld.setTransfersDisabled(true);
    await expect(vault.connect(player).claimPrize(1, 100, 1, 1000, []))
      .to.be.revertedWithCustomError(wld, "TransfersDisabled");
    expect(await token.balanceOf(player.address)).to.equal(100n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);
    expect(await wld.balanceOf(player.address)).to.equal(0n);
    expect(await vault.prizeClaimed(1, player.address)).to.equal(false);
    expect(await vault.claimedAmount(1)).to.equal(0n);
    expect(await vault.totalAccounted()).to.equal(1000n);

    await wld.setTransfersDisabled(false);
    await expect(vault.connect(player).claimPrize(1, 100, 1, 1000, []))
      .to.emit(token, "PrizeTokenBurned").withArgs(player.address, 100n);
    expect(await token.balanceOf(player.address)).to.equal(0n);
    expect(await wld.balanceOf(player.address)).to.equal(1000n);
  });

  it("rejects invalid proofs and requires enough token de temporada plus a purchased seasonal parcel", async function () {
    const { player, outsider, manager, token, production, vault, wld, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1,snapshotBlock,player.address,100,1,1000);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);
    await approveAudit(vault, 1);
    await finalizeAfterAudit(vault, 1);
    await expect(vault.connect(outsider).claimPrize(1, 100, 1, 1000, []))
      .to.be.revertedWithCustomError(vault, "WinnerMustOwnParcel");
    await expect(vault.connect(player).claimPrize(1, 99, 1, 1000, []))
      .to.be.revertedWithCustomError(vault, "InvalidProof");
    await expect(vault.connect(player).claimPrize(1, 100, 2, 1000, []))
      .to.be.revertedWithCustomError(vault, "NoPrize");
    await token.connect(player).transfer(outsider.address, 100);
    expect(await token.balanceOf(player.address)).to.equal(0n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);
    await expect(vault.connect(player).claimPrize(1, 100, 1, 1000, []))
      .to.be.revertedWithCustomError(token, "InsufficientFreeBalance");
    expect(await wld.balanceOf(player.address)).to.equal(0n);
    expect(await vault.prizeClaimed(1, player.address)).to.equal(false);
    await token.connect(outsider).transfer(player.address, 100);
    await expect(vault.connect(player).claimPrize(1, 100, 1, 1000, []))
      .to.emit(token, "PrizeTokenBurned").withArgs(player.address, 100n)
      .and.to.emit(vault, "PrizeClaimed").withArgs(1, player.address, 1000n, 1);
    expect(await token.balanceOf(player.address)).to.equal(0n);
    expect(await token.rankingScoreOf(player.address)).to.equal(100n);
  });

  it("starts the 30-day prize claim window when the administrator launches claims", async function () {
    const { owner, player, wld, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);
    await approveAudit(vault, 1);

    // Administrative verification may take time; that time must not consume the winners' claim window.
    await moveTo(Number(season.endTime) + 7 * 24 * 60 * 60);
    await finalizeAfterAudit(vault, 1);
    const finalizedAt = await vault.finalizedAt(1);
    const finalizedBlock = await ethers.provider.getBlock("latest");
    expect(finalizedAt).to.equal(BigInt(finalizedBlock.timestamp));

    await moveTo(Number(season.endTime) + 30 * 24 * 60 * 60);
    await expect(vault.sweepExpiredPrizes(1))
      .to.be.revertedWithCustomError(vault, "ClaimWindowExpired");

    await moveTo(Number(finalizedAt) + 30 * 24 * 60 * 60 + 1);
    await vault.sweepExpiredPrizes(1);
    expect(await wld.balanceOf(owner.address)).to.equal(1000n);
    expect(await vault.totalAccounted()).to.equal(0n);
    expect(await vault.expiredPrizesSwept(1)).to.equal(true);
  });

  it("rejects a Merkle snapshot from before production was finalized", async function () {
    const { player, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    const finalizedBlock = await token.productionFinalizedBlock();
    expect(finalizedBlock).to.be.greaterThan(0n);
    await moveTo(Number(season.endTime));

    const staleSnapshotBlock = finalizedBlock - 1n;
    const staleLeaf = leafHash(1, staleSnapshotBlock, player.address, 100, 1, 1000);
    await expect(vault.publishMerkleRoot(1, staleLeaf, staleSnapshotBlock, 1, 1000))
      .to.be.revertedWithCustomError(vault, "InvalidSnapshot");

    const validSnapshotBlock = await ethers.provider.getBlockNumber();
    const validLeaf = leafHash(1, validSnapshotBlock, player.address, 100, 1, 1000);
    await expect(vault.publishMerkleRoot(1, validLeaf, validSnapshotBlock, 1, 1000))
      .to.emit(vault, "MerkleRootPublished");
  });

  it("requires the complete prize pool to be allocated whenever at least one winner exists", async function () {
    const { player, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();

    const partialLeaf = leafHash(1, snapshotBlock, player.address, 100, 1, 200);
    await expect(vault.publishMerkleRoot(1, partialLeaf, snapshotBlock, 1, 200))
      .to.be.revertedWithCustomError(vault, "InvalidRoot");

    const fullPoolLeaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.publishMerkleRoot(1, fullPoolLeaf, snapshotBlock, 1, 1000);
    expect(await vault.totalAllocated(1)).to.equal(1000n);
    expect(await vault.prizePool(1)).to.equal(1000n);
  });

  it("requires all three audit checks before owner-authorized claim activation", async function () {
    const { owner, player, outsider, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);

    await expect(vault.connect(outsider).setAuditCheck(1, 0, true))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedAuditor");
    await expect(vault.setAuditCheck(1, 0, true))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedAuditor");
    await vault.setAuthorizedAuditor(1, outsider.address, true);
    await vault.connect(outsider).setAuditCheck(1, 0, true);
    await vault.connect(outsider).setAuditCheck(1, 1, true);
    await expect(vault.finalizeSeason(1)).to.be.revertedWithCustomError(vault, "AuditChecksIncomplete");
    await vault.connect(outsider).setAuditCheck(1, 2, true);
    await expect(vault.connect(outsider).finalizeSeason(1))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(outsider.address);
    await finalizeAfterAudit(vault, 1);
    expect(await vault.seasonFinalized(1)).to.equal(true);
  });

  it("resets all internal checks when an unfinalized root is cancelled", async function () {
    const { player, token, production, vault, start, season } = await fixture();
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);
    await approveAudit(vault, 1);
    await vault.cancelMerkleRoot(1);
    for (const checkId of [0, 1, 2]) expect(await vault.auditCheckPassed(1, checkId)).to.equal(false);
  });

  it("lets the restricted auditor record checks but keeps root publication and claim activation separate", async function () {
    const { owner, player, outsider, token, production, vault, start, season } = await fixture();
    const [finalizer, auditor] = await ethers.getSigners().then(signers => [signers[4], signers[5]]);
    await vault.setAuthorizedFinalizer(1, finalizer.address, true);
    await vault.setAuthorizedAuditor(1, auditor.address, true);
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.connect(finalizer).publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);

    await expect(vault.connect(finalizer).setAuditCheck(1, 0, true))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedAuditor");
    await expect(vault.connect(auditor).publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000))
      .to.be.revertedWithCustomError(vault, "OnlyAuthorizedFinalizer");
    await expect(vault.connect(auditor).finalizeSeason(1))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(auditor.address);
    await expect(vault.connect(auditor).setAuthorizedFinalizer(1, outsider.address, true))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(auditor.address);

    for (const checkId of [0, 1, 2]) {
      await expect(vault.connect(auditor).setAuditCheck(1, checkId, true))
        .to.emit(vault, "PrizeAuditCheckUpdated").withArgs(1, checkId, true);
    }
    await expect(vault.connect(finalizer).finalizeSeason(1))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(finalizer.address);
    await expect(vault.finalizeSeason(1)).to.emit(vault, "SeasonPrizesFinalized");
    expect(await vault.seasonFinalized(1)).to.equal(true);
  });

  it("revoking the automated auditor blocks further audit attestations", async function () {
    const { owner, player, outsider, token, production, vault, start, season } = await fixture();
    await vault.setAuthorizedAuditor(1, outsider.address, true);
    await moveTo(start);
    await mintAndFinalizeProduction(production, token, player.address);
    await moveTo(Number(season.endTime));
    const snapshotBlock = await ethers.provider.getBlockNumber();
    const leaf = leafHash(1, snapshotBlock, player.address, 100, 1, 1000);
    await vault.publishMerkleRoot(1, leaf, snapshotBlock, 1, 1000);
    await expect(vault.connect(outsider).setAuditCheck(1, 0, true))
      .to.emit(vault, "PrizeAuditCheckUpdated").withArgs(1, 0, true);
    expect(await vault.auditCheckPassed(1, 0)).to.equal(true);
    await vault.setAuthorizedAuditor(1, outsider.address, false);
    for (const checkId of [1, 2]) {
      await expect(vault.connect(outsider).setAuditCheck(1, checkId, true))
        .to.be.revertedWithCustomError(vault, "OnlyAuthorizedAuditor");
      expect(await vault.auditCheckPassed(1, checkId)).to.equal(false);
    }
  });

});
