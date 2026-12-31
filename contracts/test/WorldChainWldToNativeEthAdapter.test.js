const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("WorldChainWldToNativeEthAdapter", function () {
  async function fixture() {
    const [safe, reserve, outsider] = await ethers.getSigners();
    const Token = await ethers.getContractFactory("MockAdapterToken");
    const wld = await Token.deploy();
    const Weth = await ethers.getContractFactory("MockAdapterWeth");
    const weth = await Weth.deploy();
    const Router = await ethers.getContractFactory("MockSwapRouter02");
    const router = await Router.deploy(await wld.getAddress(), await weth.getAddress());
    const Adapter = await ethers.getContractFactory("WorldChainWldToNativeEthAdapter");
    const adapter = await Adapter.deploy(
      safe.address, await wld.getAddress(), await weth.getAddress(), await router.getAddress(), 3000
    );
    await adapter.connect(safe).configureGasReserve(reserve.address);
    await wld.mint(reserve.address, ethers.parseEther("5"));
    await wld.connect(reserve).approve(await adapter.getAddress(), ethers.parseEther("5"));
    await safe.sendTransaction({ to: await weth.getAddress(), value: ethers.parseEther("2") });
    await router.setOutput(ethers.parseEther("0.002"));
    return { safe, reserve, outsider, wld, weth, router, adapter };
  }

  it("swaps WLD through the configured V3 router, unwraps WETH and returns native ETH", async function () {
    const { reserve, wld, weth, adapter } = await fixture();
    const amountIn = ethers.parseEther("1");
    const minOut = ethers.parseEther("0.0015");
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 300;
    const before = await ethers.provider.getBalance(reserve.address);
    const tx = await adapter.connect(reserve).swapWldForNativeEth(amountIn, minOut, deadline);
    const receipt = await tx.wait();
    const after = await ethers.provider.getBalance(reserve.address);
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    expect(after - before + gasCost).to.equal(ethers.parseEther("0.002"));
    expect(await wld.balanceOf(await adapter.getAddress())).to.equal(0);
    expect(await weth.balanceOf(await adapter.getAddress())).to.equal(0);
  });

  it("only accepts calls from the configured GasReserve", async function () {
    const { outsider, adapter } = await fixture();
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 300;
    await expect(adapter.connect(outsider).swapWldForNativeEth(1, 1, deadline))
      .to.be.revertedWithCustomError(adapter, "OnlyGasReserve");
  });

  it("locks the GasReserve address after its one-time Safe configuration", async function () {
    const { safe, outsider, adapter } = await fixture();
    await expect(adapter.connect(safe).configureGasReserve(outsider.address))
      .to.be.revertedWithCustomError(adapter, "ReserveAlreadyConfigured");
  });


  it("rejects a quote below the required native ETH minimum", async function () {
    const { reserve, adapter, router } = await fixture();
    await router.setOutput(ethers.parseEther("0.001"));
    const deadline = (await ethers.provider.getBlock("latest")).timestamp + 300;
    await expect(adapter.connect(reserve).swapWldForNativeEth(
      ethers.parseEther("1"), ethers.parseEther("0.0015"), deadline
    )).to.be.revertedWith("too little output");
  });

  it("rejects an expired swap deadline", async function () {
    const { reserve, adapter } = await fixture();
    await expect(adapter.connect(reserve).swapWldForNativeEth(1, 1, 1))
      .to.be.revertedWithCustomError(adapter, "DeadlineExpired");
  });
});
