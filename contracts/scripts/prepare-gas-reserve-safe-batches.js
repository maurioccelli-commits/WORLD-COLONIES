"use strict";

const { Interface, parseUnits, getAddress } = require("ethers");
const { createSafeBatch, createSafeTransaction } = require("./safe-transaction-builder");

const CHAIN_ID = 480;
const WLD_ABI = new Interface(["function approve(address spender,uint256 amount) returns (bool)"]);
const ADAPTER_ABI = new Interface(["function configureGasReserve(address reserve)"]);

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(name + " is required.");
  return value;
}

function transaction(to, iface, method, args) {
  const fragment = iface.getFunction(method);
  return {
    to: getAddress(to),
    value: "0",
    data: iface.encodeFunctionData(fragment, args),
    contractMethod: {
      inputs: fragment.inputs.map((input, index) => ({
        internalType: input.type,
        name: input.name || "arg" + index,
        type: input.type
      })),
      name: fragment.name,
      payable: fragment.stateMutability === "payable"
    },
    contractInputsValues: Object.fromEntries(
      fragment.inputs.map((input, index) => [input.name || "arg" + index, String(args[index])])
    )
  };
}

function main() {
  const adminSafe = getAddress(required("ADMIN_SAFE_ADDRESS"));
  const reserve = getAddress(required("GAS_RESERVE_ADDRESS"));
  const adapter = getAddress(required("GAS_RESERVE_ADAPTER_ADDRESS"));
  const devTreasury = getAddress(required("DEVELOPMENT_TREASURY_ADDRESS"));
  const allowance = parseUnits(required("GAS_RESERVE_WLD_ALLOWANCE"), 18);
  if (allowance <= 0n) throw new Error("GAS_RESERVE_WLD_ALLOWANCE must be greater than zero.");

  const adapterConfig = createSafeTransaction(
    adapter, ADAPTER_ABI, "configureGasReserve", [reserve]
  );
  const treasuryApproval = transaction(
    required("WLD_TOKEN_ADDRESS"), WLD_ABI, "approve", [reserve, allowance]
  );

  const output = {
    chainId: CHAIN_ID,
    note: "Preparation only. Import the batch into the correct Safe and review every address and allowance before signing.",
    adminSafeBatch: createSafeBatch({
      chainId: CHAIN_ID,
      safeAddress: adminSafe,
      creatorAddress: process.env.ADMIN_SAFE_OWNER_ADDRESS || "",
      name: "WORLD COLONIES — Configure GasReserve adapter",
      description: "One-time binding of the Uniswap adapter to the GasReserve contract.",
      transactions: [adapterConfig]
    }),
    developmentTreasuryApproval: {
      treasury: devTreasury,
      token: getAddress(required("WLD_TOKEN_ADDRESS")),
      spender: reserve,
      allowanceWld: process.env.GAS_RESERVE_WLD_ALLOWANCE,
      transaction: treasuryApproval
    }
  };

  const devTreasurySafe = process.env.DEVELOPMENT_TREASURY_SAFE_ADDRESS;
  if (devTreasurySafe) {
    if (getAddress(devTreasurySafe) !== devTreasury) {
      throw new Error("DEVELOPMENT_TREASURY_SAFE_ADDRESS must equal DEVELOPMENT_TREASURY_ADDRESS.");
    }
    output.developmentTreasurySafeBatch = createSafeBatch({
      chainId: CHAIN_ID,
      safeAddress: devTreasury,
      creatorAddress: process.env.DEVELOPMENT_TREASURY_OWNER_ADDRESS || "",
      name: "WORLD COLONIES — Approve capped GasReserve WLD allowance",
      description: "Finite WLD allowance. GasReserve pulls only the exact shortfall within on-chain caps.",
      transactions: [treasuryApproval]
    });
  } else {
    output.developmentTreasuryApproval.note =
      "If the treasury is an EOA, send this approval transaction from that EOA. If it is a Safe, set DEVELOPMENT_TREASURY_SAFE_ADDRESS and regenerate its Safe batch.";
  }

  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}

module.exports = { transaction };
