const { expect } = require("chai");
const { ethers } = require("hardhat");
const { findMinimumInput, ethToUsd6, usd6ToWei } = require("../scripts/gas-reserve-keeper");

const FORK_ENABLED = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true";
const WLD = "0x2cFc85d8E48F8EAB294be644d9E25C3030863003";
const WETH = "0x4200000000000000000000000000000000000006";
const SWAP_ROUTER = "0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6";
const QUOTER = "0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c";
const FACTORY = "0x7a5028BDa40e7B173C278C5342087826455ea25a";
const WITNET = "0x1111AbA2164AcdC6D291b08DfB374280035E1111";
const CANDIDATE_POOL = "0x494d68e3cab640fa50f4c1b3e2499698d1a173a0";
const ETH_USD_ID = ethers.id("Price-ETH/USD-6");

(FORK_ENABLED ? describe : describe.skip)("GasReserve World Chain Mainnet fork", function () {
  it("verifies the live WLD/WETH pool and refills the operator with native ETH", async function () {
    const [safe, operator, keeper] = await ethers.getSigners();
    const provider = ethers.provider;
    const factory = new ethers.Contract(FACTORY, [
      "function getPool(address tokenA,address tokenB,uint24 fee) view returns (address)"
    ], provider);
    const poolAddress = await factory.getPool(WLD, WETH, 3000);
    expect(ethers.getAddress(poolAddress)).to.equal(ethers.getAddress(CANDIDATE_POOL));

    const feed = new ethers.Contract(WITNET, [
      "function currencyPairId(string caption) pure returns (bytes32)",
      "function supportsCurrencyPair(bytes32 id) view returns (bool)",
      "function valueFor(bytes32 id) view returns (int256,uint256,uint256)"
    ], provider);
    const canonicalFeedId = await feed.currencyPairId("Price-ETH/USD-6");
    expect(ETH_USD_ID).to.equal(canonicalFeedId);
    expect(await feed.supportsCurrencyPair(canonicalFeedId)).to.equal(true);
    const [price, updatedAt, status] = await feed.valueFor(canonicalFeedId);
    const block = await provider.getBlock("latest");
    if (price <= 0n) {
      const feedAddress = await feed.getPriceFeed(canonicalFeedId);
      const feedDetails = new ethers.Contract(feedAddress, [
        "function lastValue() view returns (int256,uint256,bytes32,uint256)",
        "function pendingUpdate() view returns (bool)",
        "function latestUpdateErrorMessage() view returns (string)"
      ], provider);
      const [lastPrice, lastTimestamp, , lastStatus] = await feedDetails.lastValue();
      const pending = await feedDetails.pendingUpdate();
      const updateError = await feedDetails.latestUpdateErrorMessage();
      throw new Error(`Witnet ETH/USD feed returned no price: routerTimestamp=${updatedAt}, routerStatus=${status}, feed=${feedAddress}, lastPrice=${lastPrice}, lastTimestamp=${lastTimestamp}, lastStatus=${lastStatus}, pending=${pending}, updateError=${updateError}`);
    }
    expect([200n, 400n, 404n]).to.include(status);
    expect(BigInt(block.timestamp) - updatedAt).to.be.at.most(26n * 60n * 60n);

    await provider.send("hardhat_setBalance", [operator.address, "0x1c6bf52634000"]); // 0.0005 ETH, below the USD 2 trigger
    await provider.send("hardhat_setBalance", [poolAddress, "0x56bc75e2d63100000"]); // 100 ETH for impersonated pool gas
    await provider.send("hardhat_impersonateAccount", [poolAddress]);
    const poolSigner = await ethers.getSigner(poolAddress);

    const Adapter = await ethers.getContractFactory("WorldChainWldToNativeEthAdapter");
    const adapter = await Adapter.deploy(safe.address, WLD, WETH, SWAP_ROUTER, 3000);
    await adapter.waitForDeployment();

    const Reserve = await ethers.getContractFactory("GasReserve");
    const reserve = await Reserve.deploy(
      safe.address, WLD, poolAddress, operator.address, keeper.address, WITNET,
      await adapter.getAddress(), 2_000_000, 3_000_000,
      ethers.parseEther("100"), ethers.parseEther("200"), 60
    );
    await reserve.waitForDeployment();
    await adapter.connect(safe).configureGasReserve(await reserve.getAddress());

    const wld = new ethers.Contract(WLD, [
      "function balanceOf(address) view returns (uint256)",
      "function approve(address,uint256) returns (bool)"
    ], provider);
    const budget = ethers.parseEther("100");
    expect(await wld.balanceOf(poolAddress)).to.be.greaterThanOrEqual(budget);
    await wld.connect(poolSigner).approve(await reserve.getAddress(), budget);

    const targetWei = usd6ToWei(3_000_000n, price, 6);
    const operatorBefore = await provider.getBalance(operator.address);
    const requiredEth = targetWei - operatorBefore;
    const quoter = new ethers.Contract(QUOTER, [
      "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256,uint160,uint32,uint256)"
    ], provider);
    const amountIn = await findMinimumInput(quoter, WLD, WETH, 3000, budget, requiredEth);
    const developmentWldBefore = await wld.balanceOf(poolAddress);
    const deadline = BigInt(block.timestamp) + 300n;
    await reserve.connect(keeper).refill(amountIn, requiredEth, deadline);

    const operatorAfter = await provider.getBalance(operator.address);
    expect(operatorAfter).to.be.greaterThanOrEqual(targetWei);
    expect(await wld.balanceOf(await reserve.getAddress())).to.equal(0n);
    expect(await wld.balanceOf(poolAddress)).to.equal(developmentWldBefore - amountIn);
    expect(ethToUsd6(operatorAfter, price, 6)).to.be.greaterThanOrEqual(3_000_000n);
    await provider.send("hardhat_stopImpersonatingAccount", [poolAddress]);
  });
});
