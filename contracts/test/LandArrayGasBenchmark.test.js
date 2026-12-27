const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("Seasonal parcel array gas benchmark", function () {
  it("measures the per-mint cost of appending a compact local parcel ID", async function () {
    const [owner, buyer] = await ethers.getSigners();
    const NFT = await ethers.getContractFactory("SeasonalLandNFT");
    const indexed = await NFT.deploy(owner.address);
    await indexed.configureSeasonIdentity(1);
    await indexed.setSale(owner.address);

    const Baseline = await ethers.getContractFactory("LegacyLandMintBaseline");
    const legacy = await Baseline.deploy(owner.address);
    await legacy.setSale(owner.address);

    let indexedMintGas = 0n;
    let legacyMintGas = 0n;
    const sampleSize = 20;
    for (let landId = 1; landId <= sampleSize; landId++) {
      const indexedReceipt = await (await indexed.mintTo(buyer.address, landId)).wait();
      const legacyReceipt = await (await legacy.mintTo(buyer.address, landId)).wait();
      indexedMintGas += indexedReceipt.gasUsed;
      legacyMintGas += legacyReceipt.gasUsed;
    }

    const delta = indexedMintGas - legacyMintGas;
    console.log("[GAS] parcel mint baseline", {
      sampleSize,
      legacyTotal: legacyMintGas.toString(),
      indexedTotal: indexedMintGas.toString(),
      totalIndexOverhead: delta.toString(),
      averageIndexOverheadPerMint: (delta / BigInt(sampleSize)).toString()
    });
    expect(await indexed.existingLandIdsLength()).to.equal(BigInt(sampleSize));
    expect(await indexed.existingLandIdAt(sampleSize - 1)).to.equal(BigInt(sampleSize));
    expect(indexedMintGas).to.be.gt(legacyMintGas);
  });
});
