const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SeasonEventEngine", function () {
  async function fixture() {
    const [owner, outsider] = await ethers.getSigners();
    const Manager = await ethers.getContractFactory("SeasonManager");
    const manager = await Manager.deploy(owner.address);
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const seasonStart = now + 100;
    await manager["createSeason(string,string,uint64,uint64)"]("Event Season", "EVT", seasonStart, 7);
    const Engine = await ethers.getContractFactory("SeasonEventEngine");
    const engine = await Engine.deploy(owner.address, await manager.getAddress());
    return { owner, outsider, manager, engine, seasonStart, now };
  }
  async function moveTo(timestamp) {
    await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
    await ethers.provider.send("evm_mine", []);
  }
  it("binds only to its own season manager and can be configured once", async function () {
    const { owner, manager, engine, seasonStart } = await fixture();
    const OtherManager = await ethers.getContractFactory("SeasonManager");
    const otherManager = await OtherManager.deploy(owner.address);
    const OtherEngine = await ethers.getContractFactory("SeasonEventEngine");
    const wrongManagerEngine = await OtherEngine.deploy(owner.address, await otherManager.getAddress());
    await expect(OtherEngine.deploy((await ethers.getSigners())[1].address, await manager.getAddress()))
      .to.be.revertedWithCustomError(OtherEngine, "InvalidAdminOwner");
    await expect(manager.setSeasonEventEngine(1, await wrongManagerEngine.getAddress()))
      .to.be.revertedWithCustomError(manager, "InvalidEventEngine");
    await manager.setSeasonEventEngine(1, await engine.getAddress());
    expect(await manager.eventEngineForSeason(1)).to.equal(await engine.getAddress());
    await expect(manager.setSeasonEventEngine(1, await engine.getAddress()))
      .to.be.revertedWithCustomError(manager, "EventEngineAlreadyConfigured");
  });
  it("schedules an X2 production event and exposes it only in its active window", async function () {
    const { engine, seasonStart } = await fixture();
    const start = seasonStart + 3600, end = start + 7200;
    await engine.scheduleProductionMultiplier(1, start, end, 20_000);
    expect(await engine.eventCount(1)).to.equal(1);
    expect((await engine["getEvent(uint256,uint256)"](1, 0)).valueBps).to.equal(20_000);
    expect(await engine.productionMultiplierBps(1)).to.equal(10_000);
    await moveTo(start);
    expect(await engine.productionMultiplierBps(1)).to.equal(20_000);
    await moveTo(end);
    expect(await engine.productionMultiplierBps(1)).to.equal(10_000);
  });
  it("rejects overlapping enabled events for the same season", async function () {
    const { engine, seasonStart } = await fixture();
    const start = seasonStart + 3600;
    await engine.scheduleProductionMultiplier(1, start, start + 7200, 20_000);
    await expect(engine.scheduleProductionMultiplier(1, start + 3600, start + 10_800, 30_000))
      .to.be.revertedWithCustomError(engine, "OverlappingEvent");
  });
  it("rejects re-enabling a future event when another enabled event now overlaps it", async function () {
    const { engine, seasonStart } = await fixture();
    const start = seasonStart + 3600;
    await engine.scheduleProductionMultiplier(1, start, start + 7200, 20_000);
    await engine.setEventEnabled(1, 0, false);
    await engine.scheduleProductionMultiplier(1, start + 3600, start + 10_800, 30_000);
    await expect(engine.setEventEnabled(1, 0, true))
      .to.be.revertedWithCustomError(engine, "OverlappingEvent");
  });
  it("rejects events outside the season, past events and invalid multipliers", async function () {
    const { engine, seasonStart, now, manager } = await fixture();
    const season = await manager.seasons(1);
    await expect(engine.scheduleProductionMultiplier(1, seasonStart - 1, seasonStart + 10, 20_000))
      .to.be.revertedWithCustomError(engine, "InvalidEventWindow");
    await expect(engine.scheduleProductionMultiplier(1, seasonStart, Number(season.endTime) + 1, 20_000))
      .to.be.revertedWithCustomError(engine, "InvalidEventWindow");
    await expect(engine.scheduleProductionMultiplier(1, now, seasonStart + 10, 20_000))
      .to.be.revertedWithCustomError(engine, "InvalidEventWindow");
    await expect(engine.scheduleProductionMultiplier(1, seasonStart, seasonStart + 10, 9_999))
      .to.be.revertedWithCustomError(engine, "InvalidEventValue");
  });
  it("allows disabling a future event but never changing it after it starts", async function () {
    const { engine, seasonStart } = await fixture();
    const start = seasonStart + 3600;
    await engine.scheduleProductionMultiplier(1, start, start + 3600, 20_000);
    await engine.setEventEnabled(1, 0, false);
    expect(await engine.productionMultiplierBps(1)).to.equal(10_000);
    await engine.setEventEnabled(1, 0, true);
    await moveTo(start);
    await expect(engine.setEventEnabled(1, 0, false))
      .to.be.revertedWithCustomError(engine, "InvalidEventWindow");
  });
  it("restricts event administration to the configured owner", async function () {
    const { engine, outsider, seasonStart } = await fixture();
    await expect(engine.connect(outsider).scheduleProductionMultiplier(1, seasonStart, seasonStart + 3600, 20_000))
      .to.be.revertedWithCustomError(engine, "Unauthorized");
  });

  it("follows SeasonManager ownership and immediately revokes the former owner", async function () {
    const { owner, outsider, manager, engine, seasonStart } = await fixture();
    await manager.setSeasonEventEngine(1, await engine.getAddress());
    expect(await engine.owner()).to.equal(owner.address);
    await manager.transferOwnership(outsider.address);
    expect(await engine.owner()).to.equal(outsider.address);
    await expect(engine.scheduleProductionMultiplier(1, seasonStart, seasonStart + 3600, 20_000))
      .to.be.revertedWithCustomError(engine, "Unauthorized");
    await engine.connect(outsider).scheduleProductionMultiplier(1, seasonStart, seasonStart + 3600, 20_000);
  });
  it("freezes adding, disabling, and re-enabling events when the season starts", async function () {
    const { engine, seasonStart } = await fixture();
    const eventStart = seasonStart + 3600;
    await engine.scheduleProductionMultiplier(1, eventStart, eventStart + 3600, 20_000);
    await moveTo(seasonStart);
    await expect(engine.scheduleProductionMultiplier(1, eventStart + 7200, eventStart + 10_800, 30_000))
      .to.be.revertedWithCustomError(engine, "InvalidEventWindow");
    await expect(engine.setEventEnabled(1, 0, false))
      .to.be.revertedWithCustomError(engine, "InvalidEventWindow");
  });

});
