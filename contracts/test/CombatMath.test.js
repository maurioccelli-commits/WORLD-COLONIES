const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatMath", function () {
  async function deployHarness() {
    const Factory = await ethers.getContractFactory("CombatMathHarness");
    return Factory.deploy();
  }

  it("applies one percentage point per token and distributes force by avatar or parcel count", async function () {
    const math = await deployHarness();
    const one = ethers.parseUnits("1", 18);
    const oneHundred = ethers.parseUnits("100", 18);

    expect(await math.forcePerUnit(one, 1)).to.equal(one);
    expect(await math.forcePerUnit(oneHundred, 1)).to.equal(ethers.parseUnits("100", 18));
    expect(await math.forcePerUnit(oneHundred, 2)).to.equal(ethers.parseUnits("50", 18));
    expect(await math.forcePerUnit(oneHundred, 4)).to.equal(ethers.parseUnits("25", 18));
    expect(await math.forcePerUnit(ethers.parseUnits("1", 18), 2)).to.equal(ethers.parseUnits("0.5", 18));
    await expect(math.forcePerUnit(one, 0)).to.be.revertedWithCustomError(math, "ZeroForceUnits");
  });

  it("maps the approved per-avatar CLY thresholds to the exact attack percentages", async function () {
    const math = await deployHarness();
    const table = [
      ["12.5", "10"], ["25", "20"], ["50", "30"], ["100", "40"], ["200", "50"],
      ["400", "60"], ["800", "70"], ["1600", "80"], ["3200", "90"], ["6400", "100"]
    ];
    for (const [tokens, percent] of table) {
      expect(await math.attackPercentageForTokens(ethers.parseUnits(tokens, 18)))
        .to.equal(ethers.parseUnits(percent, 18));
    }
    expect(await math.attackPercentageForTokens(ethers.parseUnits("12.49", 18))).to.equal(0n);
  });

  it("matches the approved 100% attack reference table", async function () {
    const math = await deployHarness();
    const production = ethers.parseUnits("1000", 18);
    const cases = [
      [0n, ethers.parseUnits("500", 18)],
      [25n, ethers.parseUnits("375", 18)],
      [50n, ethers.parseUnits("250", 18)],
      [75n, ethers.parseUnits("125", 18)],
      [100n, 0n],
    ];

    for (const [defense, expectedLoot] of cases) {
      expect(await math.calculateLoot(production, 100n, defense)).to.equal(expectedLoot);
    }
  });

  it("calculates very narrow wins proportionally, not as a fixed reward", async function () {
    const math = await deployHarness();
    const production = ethers.parseUnits("1000", 18);

    expect(await math.calculateLoot(production, 1000n, 999n)).to.equal(ethers.parseUnits("0.5", 18));
    expect(await math.calculateLoot(production, 1000n, 990n)).to.equal(ethers.parseUnits("5", 18));
    expect(await math.calculateLoot(production, 1000n, 980n)).to.equal(ethers.parseUnits("10", 18));
  });

  it("returns zero on a tie or when defense is greater", async function () {
    const math = await deployHarness();

    expect(await math.calculateLoot(ethers.parseUnits("1000", 18), 100n, 100n)).to.equal(0n);
    expect(await math.calculateLoot(ethers.parseUnits("1000", 18), 99n, 100n)).to.equal(0n);
  });

  it("returns zero when no production is available", async function () {
    const math = await deployHarness();

    expect(await math.calculateLoot(0n, 100n, 0n)).to.equal(0n);
  });

  it("rounds down to the smallest token unit and never rounds up", async function () {
    const math = await deployHarness();

    // Values are in 18-decimal token base units; only the final smallest unit is discarded.
    const oneToken = ethers.parseUnits("1", 18);
    const fiveTokens = ethers.parseUnits("5", 18);
    expect(await math.calculateLoot(oneToken, 3n, 0n)).to.equal(oneToken / 2n);
    expect(await math.calculateLoot(fiveTokens, 3n, 1n)).to.equal(ethers.parseUnits("1.666666666666666666", 18));
  });

  it("uses full-precision multiplication for large balances", async function () {
    const math = await deployHarness();
    const production = (1n << 200n);
    const attack = (1n << 180n);
    const defense = attack / 2n;
    expect(await math.calculateLoot(production, attack, defense)).to.equal(production / 4n);
  });

  it("rejects zero attack force", async function () {
    const math = await deployHarness();

    await expect(math.calculateLoot(1000n, 0n, 0n))
      .to.be.revertedWithCustomError(math, "ZeroAttackForce");
  });
});
