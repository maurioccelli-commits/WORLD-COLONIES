const { expect } = require("chai");
const { ethToUsd6, usd6ToWei, findMinimumInput, minBigInt } = require("../scripts/gas-reserve-keeper");

describe("GasReserve keeper calculations", function () {
  it("converts native ETH to USD 6-decimal units using the feed precision", function () {
    expect(ethToUsd6(10n ** 15n, 2000n * 10n ** 8n, 8)).to.equal(2_000_000n);
  });

  it("converts the USD target to native ETH using the same oracle precision", function () {
    expect(usd6ToWei(3_000_000n, 2000n * 10n ** 8n, 8)).to.equal(15n * 10n ** 14n);
  });

  it("finds the smallest bounded WLD input that reaches the ETH target", async function () {
    const quoter = {
      quoteExactInputSingle: {
        staticCall: async ({ amountIn }) => ({ amountOut: amountIn * 3n })
      }
    };
    const input = await findMinimumInput(quoter, "0x0000000000000000000000000000000000000001",
      "0x0000000000000000000000000000000000000002", 3000, 100n, 101n);
    expect(input).to.equal(34n);
  });

  it("takes the strictest refill budget bound", function () {
    expect(minBigInt(100n, 70n, 90n)).to.equal(70n);
  });
});
