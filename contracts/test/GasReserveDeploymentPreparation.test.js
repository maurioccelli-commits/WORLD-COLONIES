const { expect } = require("chai");
const { parseEther } = require("ethers");
const { usdToWei, usdTwoToWei, buildConstructorArgs } = require("../scripts/prepare-gas-reserve-deployment");

describe("GasReserve deployment preparation", function () {
  it("converts the approved USD 2 minimum and USD 5 target into fixed wei", function () {
    expect(usdTwoToWei("2000")).to.equal(parseEther("0.001"));
    expect(usdToWei("5", "2000")).to.equal(parseEther("0.0025"));
  });

  it("prepares constructor args with the fixed ETH minimum and no oracle", function () {
    const env = {
      ETH_USD_PRICE_USD: "2000",
      GAS_RESERVE_TARGET_USD: "5",
      GAS_RESERVE_MAX_WLD_PER_REFILL: "5",
      GAS_RESERVE_MAX_WLD_PER_DAY: "10",
      GAS_RESERVE_COOLDOWN_SECONDS: "21600",
      ADMIN_SAFE_ADDRESS: "0x0000000000000000000000000000000000000001",
      WLD_TOKEN_ADDRESS: "0x0000000000000000000000000000000000000002",
      DEVELOPMENT_TREASURY_ADDRESS: "0x0000000000000000000000000000000000000003",
      OPERATOR_ADDRESS: "0x0000000000000000000000000000000000000004",
      KEEPER_ADDRESS: "0x0000000000000000000000000000000000000005",
      GAS_RESERVE_ADAPTER_ADDRESS: "0x0000000000000000000000000000000000000006"
    };
    const prepared = buildConstructorArgs(env);
    expect(prepared.args).to.have.length(11);
    expect(prepared.minimumWei).to.equal(parseEther("0.001"));
    expect(prepared.targetWei).to.equal(parseEther("0.0025"));
    expect(prepared.targetUsd).to.equal("5");
  });

  it("rejects a target at or below the computed minimum", function () {
    expect(() => buildConstructorArgs({
      ETH_USD_PRICE_USD: "2000", GAS_RESERVE_TARGET_USD: "1",
      GAS_RESERVE_MAX_WLD_PER_REFILL: "5", GAS_RESERVE_MAX_WLD_PER_DAY: "10",
      GAS_RESERVE_COOLDOWN_SECONDS: "21600",
      ADMIN_SAFE_ADDRESS: "0x0000000000000000000000000000000000000001",
      WLD_TOKEN_ADDRESS: "0x0000000000000000000000000000000000000002",
      DEVELOPMENT_TREASURY_ADDRESS: "0x0000000000000000000000000000000000000003",
      OPERATOR_ADDRESS: "0x0000000000000000000000000000000000000004",
      KEEPER_ADDRESS: "0x0000000000000000000000000000000000000005",
      GAS_RESERVE_ADAPTER_ADDRESS: "0x0000000000000000000000000000000000000006"
    })).to.throw("Invalid GasReserve thresholds");
  });
});
