"use strict";

function valueForSafeBuilder(value) {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return JSON.stringify(value.map(item => typeof item === "bigint" ? item.toString() : item));
  if (value === null || value === undefined) throw new Error("Safe transaction arguments cannot be null or undefined.");
  return String(value);
}

function createSafeTransaction(to, contractInterface, functionName, args) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(to)) throw new Error("Safe transaction target must be a valid EVM address.");
  const fragment = contractInterface.getFunction(functionName);
  if (!fragment) throw new Error("Unknown contract method: " + functionName);
  if (fragment.inputs.length !== args.length) throw new Error("Wrong argument count for " + functionName + ".");
  const inputs = fragment.inputs.map((input, index) => ({
    internalType: input.type,
    name: input.name || "arg" + index,
    type: input.type
  }));
  const values = {};
  inputs.forEach((input, index) => { values[input.name] = valueForSafeBuilder(args[index]); });
  return {
    to,
    value: "0",
    data: null,
    contractMethod: {
      inputs,
      name: fragment.name,
      payable: fragment.stateMutability === "payable"
    },
    contractInputsValues: values
  };
}

function createSafeBatch({ chainId, safeAddress, creatorAddress = "", name, description, transactions, createdAt = Date.now() }) {
  if (!Number.isSafeInteger(Number(chainId)) || Number(chainId) <= 0) throw new Error("Invalid Safe batch chain ID.");
  if (!/^0x[0-9a-fA-F]{40}$/.test(safeAddress)) throw new Error("Invalid Safe address.");
  if (creatorAddress && !/^0x[0-9a-fA-F]{40}$/.test(creatorAddress)) throw new Error("Invalid Safe batch creator address.");
  if (!Array.isArray(transactions) || transactions.length === 0) throw new Error("A Safe batch must contain at least one transaction.");
  return {
    version: "1.0",
    chainId: String(chainId),
    createdAt,
    meta: {
      name,
      description,
      createdFromSafeAddress: safeAddress,
      createdFromOwnerAddress: creatorAddress
    },
    transactions
  };
}

module.exports = { createSafeBatch, createSafeTransaction };
