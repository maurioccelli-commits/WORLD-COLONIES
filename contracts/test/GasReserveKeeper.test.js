const { expect } = require("chai");
const { findMinimumInput, minBigInt, bufferedOutput } = require("../scripts/gas-reserve-keeper");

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

  it("adds a bounded quote safety margin without lowering the on-chain minimum", function () {
    expect(bufferedOutput(10000n)).to.equal(10100n);
    expect(bufferedOutput(10000n, 0n)).to.equal(10000n);
    expect(() => bufferedOutput(10000n, 501n)).to.throw("between 0 and 500 bps");
  });

  it("takes the strictest refill budget bound", function () {
    expect(minBigInt(100n, 70n, 90n)).to.equal(70n);
  });
});
