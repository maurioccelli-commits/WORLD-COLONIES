"use strict";

const { keccak256, toUtf8Bytes } = require("ethers");

function valueForSafeBuilder(value) {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return JSON.stringify(value.map(item => typeof item === "bigint" ? item.toString() : item));
  if (value === null || value === undefined) throw new Error("Safe transaction arguments cannot be null or undefined.");
  return String(value);
}

function serializeSafeBatch(value) {
  if (Array.isArray(value)) return "[" + value.map(serializeSafeBatch).join(",") + "]";
  if (typeof value === "object" && value !== null) {
    const keys = Object.keys(value).sort();
    let serialized = "{" + JSON.stringify(keys, (_key, item) => item === undefined ? null : item);
    for (const key of keys) serialized += serializeSafeBatch(value[key]) + ",";
    return serialized + "}";
  }
  return JSON.stringify(value, (_key, item) => item === undefined ? null : item);
}

function calculateSafeBatchChecksum(batch) {
  const normalized = {
    ...batch,
    meta: { ...batch.meta, name: null }
  };
  return keccak256(toUtf8Bytes(serializeSafeBatch(normalized)));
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
  const batch = {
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
  batch.meta.checksum = calculateSafeBatchChecksum(batch);
  return batch;
}

module.exports = { createSafeBatch, createSafeTransaction, calculateSafeBatchChecksum, serializeSafeBatch };
