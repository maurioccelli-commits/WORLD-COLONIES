const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("WitnetRandomnessProvider", function () {
  async function fixture() {
    const [owner, outsider] = await ethers.getSigners();
    const Witnet = await ethers.getContractFactory("MockWitnetRandomness");
    const witnet = await Witnet.deploy();
    const Provider = await ethers.getContractFactory("WitnetRandomnessProvider");
    const provider = await Provider.deploy(owner.address, await witnet.getAddress());
    const Consumer = await ethers.getContractFactory("MockRandomnessConsumer");
    const consumer = await Consumer.deploy();
    await provider.setConsumer(await consumer.getAddress(), true);
    await owner.sendTransaction({ to: await provider.getAddress(), value: ethers.parseEther("1") });
    return { owner, outsider, witnet, provider, consumer };
  }

  it("only accepts requests from authorized consumers", async function () {
    const { outsider, provider } = await fixture();
    await expect(provider.connect(outsider).requestRandomness(1))
      .to.be.revertedWithCustomError(provider, "UnauthorizedConsumer");
  });

  it("requests Witnet entropy and delivers it permissionlessly only after readiness", async function () {
    const { witnet, provider, consumer, outsider } = await fixture();
    await consumer.request(await provider.getAddress(), 77);
    const request = await provider.requests(1);
    expect(request.pending).to.equal(true);
    expect(await provider.pendingRequestCount()).to.equal(1);

    await expect(provider.connect(outsider).fulfillRandomness(1))
      .to.be.revertedWithCustomError(provider, "RandomnessNotReady");

    await witnet.setRandomized(request.requestBlock, true);
    await expect(provider.connect(outsider).fulfillRandomness(1))
      .to.emit(provider, "RandomnessDelivered");

    expect(await consumer.lastRequestId()).to.equal(1);
    expect(await consumer.lastRandomWord()).to.be.greaterThan(0);
    expect((await provider.requests(1)).pending).to.equal(false);
    expect(await provider.pendingRequestCount()).to.equal(0);
    await expect(provider.fulfillRandomness(1))
      .to.be.revertedWithCustomError(provider, "UnknownRequest");
  });

  it("uses unique request IDs and nonces for independent requests", async function () {
    const { witnet, provider, consumer } = await fixture();
    await consumer.request(await provider.getAddress(), 101);
    await consumer.request(await provider.getAddress(), 102);
    const first = await provider.requests(1);
    const second = await provider.requests(2);
    expect(first.nonce).not.to.equal(second.nonce);
    expect(await provider.nextRequestId()).to.equal(3);

    await witnet.setRandomized(first.requestBlock, true);
    await witnet.setRandomized(second.requestBlock, true);
    // The consumer fixture is single-request oriented; the adapter still tracks both independently.
    expect(first.pending).to.equal(true);
    expect(second.pending).to.equal(true);
  });


  it("derives independent nonces when multiple requests share one EVM block", async function () {
    const [owner] = await ethers.getSigners();
    const Witnet = await ethers.getContractFactory("MockWitnetRandomness");
    const witnet = await Witnet.deploy();
    const Provider = await ethers.getContractFactory("WitnetRandomnessProvider");
    const provider = await Provider.deploy(owner.address, await witnet.getAddress());
    const Batch = await ethers.getContractFactory("MockBatchRandomnessConsumer");
    const batch = await Batch.deploy();
    await provider.setConsumer(await batch.getAddress(), true);
    await owner.sendTransaction({ to: await provider.getAddress(), value: ethers.parseEther("1") });

    await batch.requestTwice(await provider.getAddress());
    const first = await provider.requests(1);
    const second = await provider.requests(2);
    expect(first.requestBlock).to.equal(second.requestBlock);
    expect(first.nonce).not.to.equal(second.nonce);
    expect(await provider.pendingRequestCount()).to.equal(2);
  });


  it("clears a completed Witnet request that failed without fabricating a result", async function () {
    const { witnet, provider, consumer } = await fixture();
    await consumer.request(await provider.getAddress(), 303);
    const request = await provider.requests(1);
    await witnet.setRandomized(request.requestBlock, true);
    await witnet.setFailed(request.requestBlock, true);

    await expect(provider.clearFailedRequest(1))
      .to.emit(provider, "FailedRandomnessCleared");
    expect(await provider.pendingRequestCount()).to.equal(0);
    expect((await provider.requests(1)).pending).to.equal(false);
    await expect(provider.fulfillRandomness(1))
      .to.be.revertedWithCustomError(provider, "UnknownRequest");
  });

  it("does not clear a request when valid randomness is available", async function () {
    const { witnet, provider, consumer } = await fixture();
    await consumer.request(await provider.getAddress(), 404);
    const request = await provider.requests(1);
    await witnet.setRandomized(request.requestBlock, true);

    await expect(provider.clearFailedRequest(1))
      .to.be.revertedWithCustomError(provider, "RandomnessStillAvailable");
    expect(await provider.pendingRequestCount()).to.equal(1);
  });

  it("only the owner can authorize consumers or withdraw idle funds", async function () {
    const { outsider, provider, consumer } = await fixture();
    await expect(provider.connect(outsider).setConsumer(await consumer.getAddress(), false))
      .to.be.revertedWithCustomError(provider, "OnlyOwner");
    await expect(provider.connect(outsider).withdrawSurplus(outsider.address))
      .to.be.revertedWithCustomError(provider, "OnlyOwner");
  });

  it("does not allow withdrawing prefunded fees while requests are pending", async function () {
    const { provider, consumer, owner } = await fixture();
    await consumer.request(await provider.getAddress(), 1);
    await expect(provider.withdrawSurplus(owner.address))
      .to.be.revertedWithCustomError(provider, "NoPendingRequests");
  });
});
