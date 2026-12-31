const { expect } = require("chai");
const { ethers } = require("hardhat");
const { findMinimumInput, bufferedOutput } = require("../scripts/gas-reserve-keeper");

const FORK_ENABLED = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true";
const WLD = "0x2cFc85d8E48F8EAB294be644d9E25C3030863003";
const WETH = "0x4200000000000000000000000000000000000006";
const SWAP_ROUTER = "0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6";
const QUOTER = "0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c";
const FACTORY = "0x7a5028BDa40e7B173C278C5342087826455ea25a";
const CANDIDATE_POOL = "0x494d68e3cab640fa50f4c1b3e2499698d1a173a0";

(FORK_ENABLED ? describe : describe.skip)("GasReserve World Chain Mainnet fork", function () {
  it("verifies WLD/WETH pool and refills operator with native ETH without an oracle", async function () {
    const [safe, operator, keeper] = await ethers.getSigners();
    const provider = ethers.provider;
    const factory = new ethers.Contract(FACTORY, [
      "function getPool(address tokenA,address tokenB,uint24 fee) view returns (address)"
    ], provider);
    const poolAddress = await factory.getPool(WLD, WETH, 3000);
    expect(ethers.getAddress(poolAddress)).to.equal(ethers.getAddress(CANDIDATE_POOL));

    const minimum = ethers.parseEther("0.001");
    const target = ethers.parseEther("0.0015");
    await provider.send("hardhat_setBalance", [operator.address, ethers.toQuantity(ethers.parseEther("0.0005"))]);
    await provider.send("hardhat_setBalance", [poolAddress, ethers.toQuantity(ethers.parseEther("100"))]);
    await provider.send("hardhat_impersonateAccount", [poolAddress]);
    const poolSigner = await ethers.getSigner(poolAddress);

    const Adapter = await ethers.getContractFactory("WorldChainWldToNativeEthAdapter");
    const adapter = await Adapter.deploy(safe.address, WLD, WETH, SWAP_ROUTER, 3000);
    await adapter.waitForDeployment();

    const Reserve = await ethers.getContractFactory("GasReserve");
    const reserve = await Reserve.deploy(
      safe.address, WLD, poolAddress, operator.address, keeper.address,
      await adapter.getAddress(), minimum, target,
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

    const operatorBefore = await provider.getBalance(operator.address);
    const requiredEth = target - operatorBefore;
    const quoter = new ethers.Contract(QUOTER, [
      "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256,uint160,uint32,uint256)"
    ], provider);
    const amountIn = await findMinimumInput(quoter, WLD, WETH, 3000, budget, bufferedOutput(requiredEth));
    const developmentWldBefore = await wld.balanceOf(poolAddress);
    const block = await provider.getBlock("latest");
    await reserve.connect(keeper).refill(amountIn, requiredEth, BigInt(block.timestamp) + 300n);

    const operatorAfter = await provider.getBalance(operator.address);
    expect(operatorAfter).to.be.greaterThanOrEqual(target);
    expect(await wld.balanceOf(await reserve.getAddress())).to.equal(0n);
    expect(await wld.balanceOf(poolAddress)).to.equal(developmentWldBefore - amountIn);
    await provider.send("hardhat_stopImpersonatingAccount", [poolAddress]);
  });
});
