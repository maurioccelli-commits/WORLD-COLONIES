const { ethers } = require("ethers");

const WORLD_CHAIN_ID = 480n;
const DEFAULT_RPC = "https://worldchain-mainnet.g.alchemy.com/public";
const DEFAULT_QUOTER = "0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c";
const DEFAULT_WLD = "0x2cFc85d8E48F8EAB294be644d9E25C3030863003";
const DEFAULT_WETH = "0x4200000000000000000000000000000000000006";
const DEFAULT_ROUTER = "0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6";
const EXPECTED_POOL_FEE = 3000n;
const DEFAULT_QUOTE_BUFFER_BPS = 100n;

const RESERVE_ABI = [
  "function operator() view returns (address)",
  "function keeper() view returns (address)",
  "function wld() view returns (address)",
  "function developmentTreasury() view returns (address)",
  "function adapter() view returns (address)",
  "function minimumOperatorEth() view returns (uint256)",
  "function targetOperatorEth() view returns (uint256)",
  "function maxWldPerRefill() view returns (uint256)",
  "function maxWldPerDay() view returns (uint256)",
  "function cooldownSeconds() view returns (uint256)",
  "function lastRefillAt() view returns (uint256)",
  "function spentToday() view returns (uint256)",
  "function spendingDay() view returns (uint256)",
  "function paused() view returns (bool)",
  "function refill(uint256 amountWldIn,uint256 minEthOut,uint256 deadline) returns (uint256)"
];
const ERC20_ABI = ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"];
const ADAPTER_ABI = [
  "function poolFee() view returns (uint24)",
  "function weth() view returns (address)",
  "function router() view returns (address)"
];
const QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)"
];

function minBigInt(...values) {
  return values.reduce((a, b) => a < b ? a : b);
}

function bufferedOutput(requiredOutput, bufferBps = DEFAULT_QUOTE_BUFFER_BPS) {
  if (bufferBps < 0n || bufferBps > 500n) throw new Error("Quote buffer must be between 0 and 500 bps");
  return (requiredOutput * (10_000n + bufferBps) + 9_999n) / 10_000n;
}

async function quoteOutput(quoter, tokenIn, tokenOut, fee, amountIn) {
  const result = await quoter.quoteExactInputSingle.staticCall({
    tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0
  });
  return result.amountOut ?? result[0];
}

async function findMinimumInput(quoter, tokenIn, tokenOut, fee, maxInput, requiredOutput) {
  if (maxInput <= 0n) throw new Error("No WLD budget available");
  const maxOutput = await quoteOutput(quoter, tokenIn, tokenOut, fee, maxInput);
  if (maxOutput < requiredOutput) throw new Error("Available WLD cannot reach the operator target");
  let low = 1n;
  let high = maxInput;
  for (let i = 0; i < 64 && low < high; i++) {
    const mid = (low + high) / 2n;
    const output = await quoteOutput(quoter, tokenIn, tokenOut, fee, mid);
    if (output >= requiredOutput) high = mid;
    else low = mid + 1n;
  }
  return low;
}

async function notify(message) {
  const url = process.env.GAS_RESERVE_ALERT_WEBHOOK;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message, service: "world-colonies-gas-reserve" })
    });
  } catch (error) {
    process.stderr.write(`GasReserve alert delivery failed: ${error.message}\n`);
  }
}

async function main() {
  let provider;
  try {
  const rpcUrl = process.env.WORLDCHAIN_RPC_URL || DEFAULT_RPC;
  const reserveAddress = process.env.GAS_RESERVE_ADDRESS;
  const privateKey = process.env.GAS_RESERVE_KEEPER_PRIVATE_KEY;
  if (!reserveAddress || !privateKey) throw new Error("Missing GAS_RESERVE_ADDRESS or GAS_RESERVE_KEEPER_PRIVATE_KEY");

  provider = new ethers.JsonRpcProvider(rpcUrl);
  const network = await provider.getNetwork();
  if (network.chainId !== WORLD_CHAIN_ID) throw new Error(`Wrong chain ID: ${network.chainId}`);

  const wallet = new ethers.Wallet(privateKey, provider);
  const reserveCode = await provider.getCode(reserveAddress);
  if (reserveCode === "0x") throw new Error("GasReserve contract has no code at configured address");

  const reserve = new ethers.Contract(reserveAddress, RESERVE_ABI, wallet);
  const [operator, configuredKeeper, wldAddress, developmentTreasury, adapterAddress,
    minEth, targetEth, maxPerRefill, maxPerDay, cooldown, lastRefillAt,
    spentToday, spendingDay, paused] = await Promise.all([
    reserve.operator(), reserve.keeper(), reserve.wld(), reserve.developmentTreasury(), reserve.adapter(),
    reserve.minimumOperatorEth(), reserve.targetOperatorEth(), reserve.maxWldPerRefill(),
    reserve.maxWldPerDay(), reserve.cooldownSeconds(), reserve.lastRefillAt(),
    reserve.spentToday(), reserve.spendingDay(), reserve.paused()
  ]);

  if (ethers.getAddress(configuredKeeper) !== ethers.getAddress(wallet.address)) {
    throw new Error("Keeper signer does not match the Safe-configured keeper address");
  }
  if (paused) return console.log(JSON.stringify({ status: "paused" }));

  const [block, operatorBalance, adapterWeth, fee, adapterRouter] = await Promise.all([
    provider.getBlock("latest"),
    provider.getBalance(operator),
    new ethers.Contract(adapterAddress, ADAPTER_ABI, provider).weth(),
    new ethers.Contract(adapterAddress, ADAPTER_ABI, provider).poolFee(),
    new ethers.Contract(adapterAddress, ADAPTER_ABI, provider).router()
  ]);

  if (ethers.getAddress(wldAddress) !== ethers.getAddress(DEFAULT_WLD) ||
      ethers.getAddress(adapterWeth) !== ethers.getAddress(DEFAULT_WETH) ||
      ethers.getAddress(adapterRouter) !== ethers.getAddress(DEFAULT_ROUTER) ||
      fee !== EXPECTED_POOL_FEE) {
    throw new Error("GasReserve token or Uniswap adapter does not match the configured World Chain deployment");
  }

  if (operatorBalance >= minEth) {
    return console.log(JSON.stringify({
      status: "healthy",
      operatorBalanceWei: operatorBalance.toString(),
      minimumOperatorEth: minEth.toString(),
      targetOperatorEth: targetEth.toString()
    }));
  }

  const day = BigInt(block.timestamp) / 86400n;
  const dailySpent = spendingDay === day ? spentToday : 0n;
  const dailyRemaining = maxPerDay > dailySpent ? maxPerDay - dailySpent : 0n;
  const wld = new ethers.Contract(wldAddress, ERC20_ABI, provider);
  const [reserveWld, developmentWld, developmentAllowance] = await Promise.all([
    wld.balanceOf(reserveAddress),
    wld.balanceOf(developmentTreasury),
    wld.allowance(developmentTreasury, reserveAddress)
  ]);
  const pullableDevelopmentWld = minBigInt(developmentWld, developmentAllowance);
  const amountLimit = minBigInt(maxPerRefill, dailyRemaining, reserveWld + pullableDevelopmentWld);
  const requiredEth = targetEth > operatorBalance ? targetEth - operatorBalance : 0n;

  if (requiredEth === 0n || amountLimit === 0n) {
    const message = "GasReserve needs attention: target or Development treasury WLD balance/allowance is insufficient.";
    await notify(message);
    throw new Error(message);
  }
  if (BigInt(block.timestamp) < lastRefillAt + cooldown) {
    return console.log(JSON.stringify({ status: "cooldown", retryAfter: (lastRefillAt + cooldown).toString() }));
  }

  const quoterAddress = process.env.WORLDCHAIN_UNISWAP_V3_QUOTER || DEFAULT_QUOTER;
  const quoter = new ethers.Contract(quoterAddress, QUOTER_ABI, provider);
  const quoteBufferBps = BigInt(process.env.GAS_RESERVE_QUOTE_BUFFER_BPS || DEFAULT_QUOTE_BUFFER_BPS.toString());
  const quoteTarget = bufferedOutput(requiredEth, quoteBufferBps);
  const amountIn = await findMinimumInput(quoter, wldAddress, adapterWeth, fee, amountLimit, quoteTarget);
  const deadline = BigInt(block.timestamp) + 120n;
  const tx = await reserve.refill(amountIn, requiredEth, deadline);
  const receipt = await tx.wait();
  const result = {
    status: "refilled",
    txHash: receipt.hash,
    operator: ethers.getAddress(operator),
    wldSpent: amountIn.toString(),
    ethTargeted: requiredEth.toString(),
    operatorBalanceAfter: (await provider.getBalance(operator)).toString()
  };
  console.log(JSON.stringify(result));
  await notify(`World Colonies gas reserve refill confirmed: ${receipt.hash}`);
  } finally {
    if (provider) await provider.destroy();
  }
}

if (require.main === module) {
  main().catch(async error => {
    process.stderr.write(`GasReserve keeper error: ${error.message}\n`);
    await notify(`World Colonies GasReserve keeper error: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { findMinimumInput, minBigInt, bufferedOutput };
