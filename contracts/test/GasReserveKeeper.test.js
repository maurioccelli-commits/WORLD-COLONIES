const { expect } = require("chai");
const { findMinimumInput, minBigInt } = require("../scripts/gas-reserve-keeper");

describe("GasReserve keeper calculations", function () {
  it("finds the smallest bounded WLD input that reaches the native ETH target", async function () {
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
