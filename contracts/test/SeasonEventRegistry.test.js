const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonEventRegistry", function () {
  async function fixture() {
    const [owner, playerA, playerB, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await manager.createSeason("Event Test", "EVT", now + 4 * 24 * 60 * 60);
    const Registry = await ethers.getContractFactory("SeasonEventRegistry");
    const registry = await Registry.deploy(owner.address, await manager.getAddress(), 1);
    const season = await manager.seasons(1);
    return { owner, playerA, playerB, outsider, manager, registry, start: Number(season.startTime), end: Number(season.endTime) };
  }

  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }

  it("is disabled by default and stores event metadata without changing game rules", async function () {
    const { owner, playerA, registry, start, end } = await fixture();
    expect(await registry.eventsEnabled()).to.equal(false);
    const tx = await registry.createEvent(
      start + 3600, start + 7200, 10, 250,
      ethers.keccak256(ethers.toUtf8Bytes("event content")),
      ethers.keccak256(ethers.toUtf8Bytes("future reward config"))
    );
    await tx.wait();
    await registry.setEventActive(1, true);
    await moveTo(start + 3600);
    await expect(registry.connect(playerA).register(1))
      .to.be.revertedWithCustomError(registry, "EventsDisabled");
    const item = await registry.events(1);
    expect(item.declaredBonusBps).to.equal(250);
    expect(item.rewardConfigHash).to.not.equal(ethers.ZeroHash);
    expect(item.endTime).to.be.lessThanOrEqual(end);
  });

  it("supports admin toggle, one registration per wallet and participant caps", async function () {
    const { owner, playerA, playerB, registry, start } = await fixture();
    await registry.createEvent(
      start + 3600, start + 7200, 1, 0,
      ethers.keccak256(ethers.toUtf8Bytes("limited event")),
      ethers.ZeroHash
    );
    await registry.setEventActive(1, true);
    await registry.setEventsEnabled(true);
    await moveTo(start + 3600);

    await expect(registry.connect(playerA).register(1))
      .to.emit(registry, "EventRegistered")
      .withArgs(1, playerA.address, 1);
    await expect(registry.connect(playerA).register(1))
      .to.be.revertedWithCustomError(registry, "AlreadyRegistered");
    await expect(registry.connect(playerB).register(1))
      .to.be.revertedWithCustomError(registry, "EventFull");

    await registry.setEventsEnabled(false);
    await expect(registry.connect(playerA).register(1))
      .to.be.revertedWithCustomError(registry, "EventsDisabled");
  });

  it("freezes event registration during a global pause", async function () {
    const { owner, playerA, manager, registry, start } = await fixture();
    const hash = ethers.keccak256(ethers.toUtf8Bytes("pause test"));
    await registry.createEvent(start + 3600, start + 7200, 10, 0, hash, ethers.ZeroHash);
    await registry.setEventActive(1, true);
    await registry.setEventsEnabled(true);
    await moveTo(start + 3600);
    await manager.pauseGame("pause event registration");
    await expect(registry.connect(playerA).register(1))
      .to.be.revertedWithCustomError(registry, "RegistrationClosed");
    await manager.resumeGame("resume event registration");
    await registry.connect(playerA).register(1);
  });

  it("rejects events outside the season and prevents retroactive activation", async function () {
    const { registry, start, end } = await fixture();
    const hash = ethers.keccak256(ethers.toUtf8Bytes("metadata"));
    await expect(registry.createEvent(start - 1, start + 3600, 10, 0, hash, ethers.ZeroHash))
      .to.be.revertedWithCustomError(registry, "InvalidEvent");
    await expect(registry.createEvent(start + 3600, end + 1, 10, 0, hash, ethers.ZeroHash))
      .to.be.revertedWithCustomError(registry, "InvalidEvent");

    await registry.createEvent(start + 3600, start + 7200, 10, 0, hash, ethers.ZeroHash);
    await moveTo(start + 3600);
    await expect(registry.setEventActive(1, true))
      .to.be.revertedWithCustomError(registry, "RegistrationClosed");
  });
});
