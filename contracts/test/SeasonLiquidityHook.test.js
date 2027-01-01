const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonLiquidityHook", function () {
  async function fixture(minimumReserve = ethers.parseEther("1000")) {
    const [owner, outsider] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("MockWLD");
    const wld = await Token.deploy();
    const seasonToken = await Token.deploy();
    const PoolManager = await ethers.getContractFactory("MockSeasonV4PoolManager");
    const poolManager = await PoolManager.deploy();
    const Deployer = await ethers.getContractFactory("SeasonLiquidityHookDeployer");
    const create2Deployer = await Deployer.deploy();
    const Hook = await ethers.getContractFactory("SeasonLiquidityHook");
    const args = ethers.AbiCoder.defaultAbiCoder().encode(
      ["address", "address", "address", "address", "uint256"],
      [await poolManager.getAddress(), await wld.getAddress(), await seasonToken.getAddress(), owner.address, minimumReserve]
    );
    const initCode = ethers.concat([Hook.bytecode, args]);
    const initCodeHash = ethers.keccak256(initCode);
    const flags = 0x3550n;
    const mask = 0x3fffn;
    let salt;
    let hookAddress;
    for (let nonce = 0n; nonce < 1_000_000n; nonce++) {
      const candidateSalt = ethers.zeroPadValue(ethers.toBeHex(nonce), 32);
      const candidate = ethers.getCreate2Address(await create2Deployer.getAddress(), candidateSalt, initCodeHash);
      if ((BigInt(candidate) & mask) === flags) {
        salt = candidateSalt;
        hookAddress = candidate;
        break;
      }
    }
    expect(hookAddress).to.not.equal(undefined);
    await create2Deployer.deploy(salt, initCode);
    const hook = Hook.attach(hookAddress);
    await hook.setPoolCreator(await poolManager.getAddress());
    const key = {
      currency0: await wld.getAddress(),
      currency1: await seasonToken.getAddress(),
      fee: 3000,
      tickSpacing: 60,
      hooks: hookAddress
    };
    const price = 1n << 96n;
    await poolManager.callBeforeInitialize(hookAddress, await poolManager.getAddress(), key, price);
    await poolManager.callAfterInitialize(hookAddress, await poolManager.getAddress(), key, price, 0);
    return { owner, outsider, wld, seasonToken, poolManager, hook, key, price };
  }

  const addParams = { tickLower: -887220, tickUpper: 887220, liquidityDelta: 1, salt: ethers.ZeroHash };
  const removeParams = { tickLower: -887220, tickUpper: 887220, liquidityDelta: -1, salt: ethers.ZeroHash };
  const swapParams = { zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: 1 };

  it("mines and validates the exact callback permission bits before pool initialization", async function () {
    const { hook, poolManager, key, price } = await fixture();
    expect(BigInt(await hook.getAddress()) & 0x3fffn).to.equal(0x3550n);
    expect(await hook.poolInitialized()).to.equal(true);
    expect(await hook.poolId()).to.not.equal(ethers.ZeroHash);
    await expect(poolManager.callBeforeInitialize(
      await hook.getAddress(),
      (await ethers.getSigners())[1].address,
      key,
      price
    )).to.be.revertedWithCustomError(hook, "PoolAlreadyInitialized");
  });

  it("tracks LP deposits, donations and token inputs, while blocking swaps and withdrawals below reserve", async function () {
    const { hook, poolManager, key } = await fixture();
    await poolManager.callAfterAddLiquidity(await hook.getAddress(), key, addParams, -2000);
    expect(await hook.trackedSeasonTokenInventory()).to.equal(2000n);

    await poolManager.callAfterSwap(await hook.getAddress(), key, swapParams, 1000);
    expect(await hook.trackedSeasonTokenInventory()).to.equal(1000n);

    await expect(poolManager.callAfterSwap(await hook.getAddress(), key, swapParams, 1))
      .to.be.revertedWithCustomError(hook, "ReserveWouldBeBreached");
    expect(await hook.trackedSeasonTokenInventory()).to.equal(1000n);

    await poolManager.callAfterSwap(await hook.getAddress(), key, swapParams, -500);
    expect(await hook.trackedSeasonTokenInventory()).to.equal(1500n);

    await expect(poolManager.callAfterRemoveLiquidity(await hook.getAddress(), key, removeParams, 600))
      .to.be.revertedWithCustomError(hook, "ReserveWouldBeBreached");
    expect(await hook.trackedSeasonTokenInventory()).to.equal(1500n);

    await poolManager.callAfterDonate(await hook.getAddress(), key, 0, 200);
    expect(await hook.trackedSeasonTokenInventory()).to.equal(1700n);
  });

  it("rejects an initial LP deposit that cannot satisfy the configured reserve", async function () {
    const { hook, poolManager, key } = await fixture(ethers.parseEther("2500"));
    await expect(poolManager.callAfterAddLiquidity(await hook.getAddress(), key, addParams, -2000))
      .to.be.revertedWithCustomError(hook, "ReserveWouldBeBreached");
    expect(await hook.trackedSeasonTokenInventory()).to.equal(0n);
  });

  it("allows only the owner to change the reserve and refuses a reserve above tracked inventory", async function () {
    const { owner, outsider, hook, poolManager, key } = await fixture();
    await poolManager.callAfterAddLiquidity(await hook.getAddress(), key, addParams, -2000);
    await expect(hook.connect(outsider).setMinimumSeasonTokenReserve(1500))
      .to.be.revertedWithCustomError(hook, "OnlyOwner");
    await expect(hook.setMinimumSeasonTokenReserve(2500))
      .to.be.revertedWithCustomError(hook, "InvalidConfiguration");
    await hook.setMinimumSeasonTokenReserve(1500);
    expect(await hook.minimumSeasonTokenReserve()).to.equal(1500n);
    await hook.transferOwnership(outsider.address);
    expect(await hook.owner()).to.equal(outsider.address);
  });
});
