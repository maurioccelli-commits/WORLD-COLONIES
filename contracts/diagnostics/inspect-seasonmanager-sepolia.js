const { JsonRpcProvider, Contract, isAddress } = require("ethers");

const RPC = process.env.WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public";
const MANAGER = "0x7D0D5bDe2A073b4A77407563c9702092d4E56255";
const EXPECTED_CHAIN_ID = 4801;

const managerAbi = [
  "function owner() view returns (address)",
  "function seasonCount() view returns (uint256)",
  "function seasons(uint256) view returns (address token,uint64 startTime,uint64 endTime)",
  "function seasonState(uint256) view returns (uint8)",
  "function phaseAt(uint256,uint64) view returns (uint8)"
];
const tokenAbi = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)"
];

(async () => {
  const provider = new JsonRpcProvider(RPC, EXPECTED_CHAIN_ID, { staticNetwork: true });
  try {
    const [network, blockNumber, managerCode] = await Promise.all([
      provider.getNetwork(), provider.getBlockNumber(), provider.getCode(MANAGER)
    ]);
    if (Number(network.chainId) !== EXPECTED_CHAIN_ID) throw new Error("Unexpected chain ID");
    if (managerCode === "0x") throw new Error("SeasonManager has no code at expected address");

    const manager = new Contract(MANAGER, managerAbi, provider);
    const [owner, seasonCount, season1] = await Promise.all([
      manager.owner(), manager.seasonCount(), manager.seasons(1)
    ]);
    const tokenAddress = season1.token;
    const report = {
      mode: "READ_ONLY",
      chainId: Number(network.chainId),
      blockNumber,
      seasonManager: MANAGER,
      managerCodeBytes: (managerCode.length - 2) / 2,
      owner,
      seasonCount: seasonCount.toString(),
      season1: {
        token: tokenAddress,
        startTime: season1.startTime.toString(),
        endTime: season1.endTime.toString(),
        validTokenAddress: isAddress(tokenAddress) && tokenAddress !== "0x0000000000000000000000000000000000000000",
        validTimeRange: season1.endTime > season1.startTime
      }
    };

    if (report.season1.validTokenAddress) {
      const tokenCode = await provider.getCode(tokenAddress);
      report.season1.tokenCodeBytes = (tokenCode.length - 2) / 2;
      if (tokenCode !== "0x") {
        const token = new Contract(tokenAddress, tokenAbi, provider);
        const [name, symbol, decimals, totalSupply] = await Promise.all([
          token.name(), token.symbol(), token.decimals(), token.totalSupply()
        ]);
        report.season1.tokenMetadata = { name, symbol, decimals: Number(decimals), totalSupply: totalSupply.toString() };
      }
    }

    if (report.season1.validTokenAddress && report.season1.validTimeRange) {
      const [state, phase] = await Promise.all([
        manager.seasonState(1), manager.phaseAt(1, season1.startTime)
      ]);
      report.season1.seasonState = Number(state);
      report.season1.phaseAtStart = Number(phase);
    }

    console.log(JSON.stringify(report, null, 2));
    if (!report.season1.validTokenAddress || !report.season1.validTimeRange || !report.season1.tokenCodeBytes) {
      process.exitCode = 2;
    }
  } finally {
    await provider.destroy();
  }
})().catch(error => {
  console.error("READ_ONLY_DIAGNOSTIC_FAILED", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
