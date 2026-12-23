const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CombatMath", function () {
  async function deployHarness() {
    const Factory = await ethers.getContractFactory("CombatMathHarness");
    return Factory.deploy();
  }

  it("matches the approved 100% attack reference table", async function () {
    const math = await deployHarness();
    const production = 1000n;
    const cases = [
      [0n, 500n],
      [25n, 375n],
      [50n, 250n],
      [75n, 125n],
      [100n, 0n],
    ];

    for (const [defense, expectedLoot] of cases) {
      expect(await math.calculateLoot(production, 100n, defense)).to.equal(expectedLoot);
    }
  });

  it("calculates very narrow wins proportionally, not as a fixed reward", async function () {
    const math = await deployHarness();
    const production = 1000n;

    expect(await math.calculateLoot(production, 1000n, 999n)).to.equal(0n);
    expect(await math.calculateLoot(production, 1000n, 990n)).to.equal(5n);
    expect(await math.calculateLoot(production, 1000n, 980n)).to.equal(10n);
  });

  it("returns zero on a tie or when defense is greater", async function () {
    const math = await deployHarness();

    expect(await math.calculateLoot(1000n, 100n, 100n)).to.equal(0n);
    expect(await math.calculateLoot(1000n, 99n, 100n)).to.equal(0n);
  });

  it("returns zero when no production is available", async function () {
    const math = await deployHarness();

    expect(await math.calculateLoot(0n, 100n, 0n)).to.equal(0n);
  });

  it("rounds down to the smallest token unit and never rounds up", async function () {
    const math = await deployHarness();

    // P=1, FA=3, FD=0 => floor(1 * 50% * 3/3) = 0.
    expect(await math.calculateLoot(1n, 3n, 0n)).to.equal(0n);
    // P=5, FA=3, FD=1 => floor(5 * 50% * 2/3) = 1.
    expect(await math.calculateLoot(5n, 3n, 1n)).to.equal(1n);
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
