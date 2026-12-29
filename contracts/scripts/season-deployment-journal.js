"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");

function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + ".tmp-" + process.pid + "-" + randomUUID();
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n", "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
  const dir = fs.openSync(path.dirname(file), "r");
  try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
}

function acquireLock(file) {
  const lockFile = file + ".lock";
  const payload = { pid: process.pid, host: os.hostname(), createdAt: new Date().toISOString() };
  try {
    fs.writeFileSync(lockFile, JSON.stringify(payload), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    let previous;
    try { previous = JSON.parse(fs.readFileSync(lockFile, "utf8")); } catch {
      throw new Error("El bloqueo del journal está dañado; requiere revisión manual: " + lockFile);
    }
    if (previous.host !== os.hostname() || !Number.isInteger(previous.pid)) {
      throw new Error("El journal está bloqueado desde otro proceso/equipo; no se iniciará un despliegue concurrente.");
    }
    try {
      process.kill(previous.pid, 0);
      throw new Error("Ya existe otro proceso utilizando el journal de esta temporada.");
    } catch (probe) {
      if (probe.code !== "ESRCH") throw probe;
      fs.unlinkSync(lockFile);
      fs.writeFileSync(lockFile, JSON.stringify(payload), { flag: "wx", mode: 0o600 });
    }
  }
  return () => { try { fs.unlinkSync(lockFile); } catch {} };
}

async function openDeploymentJournal({ ethers, provider, signer, chainId, seasonId, manager, adminOwner, filePath }) {
  const file = path.resolve(filePath || path.join(__dirname, "..", ".season-journal",
    "chain-" + chainId + "-season-" + seasonId + "-" + manager.toLowerCase() + ".json"));
  const releaseLock = acquireLock(file);
  const identity = { chainId: String(chainId), seasonId: String(seasonId), manager: manager.toLowerCase(), adminOwner: adminOwner.toLowerCase(), deployer: signer.address.toLowerCase() };
  let state;
  try {
    state = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const [key, value] of Object.entries(identity)) {
      if (String(state.identity?.[key]).toLowerCase() !== value) {
        releaseLock();
        throw new Error("La identidad del journal no coincide con la red/temporada/administrador actual.");
      }
    }
    if (!state.deployments || typeof state.deployments !== "object") throw new Error("El journal no contiene un registro de despliegues válido.");
  } catch (error) {
    if (error.code !== "ENOENT") {
      releaseLock();
      throw error;
    }
    state = { version: 1, identity, deployments: {}, steps: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    atomicWrite(file, state);
  }

  function save() {
    state.updatedAt = new Date().toISOString();
    atomicWrite(file, state);
  }

  async function deploy(contractName, args) {
    const factory = await ethers.getContractFactory(contractName, signer);
    const request = await factory.getDeployTransaction(...args);
    const initCodeHash = ethers.keccak256(request.data);
    let entry = state.deployments[contractName];
    if (entry) {
      if (entry.initCodeHash !== initCodeHash) throw new Error(contractName + ": los argumentos/código no coinciden con el despliegue guardado; se bloquea la reutilización.");
      const code = await provider.getCode(entry.address);
      if (code !== "0x") {
        entry.status = "deployed";
        save();
        return factory.attach(entry.address).connect(signer);
      }
      if (!entry.rawTransaction || !entry.transactionHash || entry.nonce === undefined) {
        throw new Error(contractName + ": journal incompleto sin transacción recuperable; requiere revisión manual.");
      }
      const latestNonce = await provider.getTransactionCount(signer.address, "latest");
      if (latestNonce > entry.nonce) {
        throw new Error(contractName + ": el nonce ya fue consumido pero no existe código en la dirección prevista; se detiene para reconciliación manual.");
      }
      let tx;
      try {
        tx = await provider.broadcastTransaction(entry.rawTransaction);
      } catch (error) {
        const message = String(error.shortMessage || error.message || error).toLowerCase();
        if (!message.includes("already known") && !message.includes("known transaction") && !message.includes("already imported")) throw error;
        tx = { hash: entry.transactionHash, wait: confirmations => provider.waitForTransaction(entry.transactionHash, confirmations || 1) };
      }
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error(contractName + ": la transacción de despliegue no fue confirmada correctamente.");
      const recoveredCode = await provider.getCode(entry.address);
      if (recoveredCode === "0x") throw new Error(contractName + ": transacción confirmada pero sin código en la dirección prevista.");
      entry.status = "deployed";
      entry.receiptBlock = receipt.blockNumber;
      save();
      return factory.attach(entry.address).connect(signer);
    }

    const nonce = await signer.getNonce("pending");
    const address = ethers.getCreateAddress({ from: signer.address, nonce });
    const populated = await signer.populateTransaction({ ...request, nonce });
    const rawTransaction = await signer.signTransaction(populated);
    const transactionHash = ethers.keccak256(rawTransaction);
    entry = { address, nonce, initCodeHash, rawTransaction, transactionHash, status: "prepared", contractName };
    state.deployments[contractName] = entry;
    save();

    const tx = await provider.broadcastTransaction(rawTransaction);
    if (tx.hash.toLowerCase() !== transactionHash.toLowerCase()) throw new Error(contractName + ": hash de transacción distinto al registrado.");
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1 || (await provider.getCode(address)) === "0x") {
      throw new Error(contractName + ": despliegue no confirmado; el journal conserva la transacción para reanudar.");
    }
    entry.status = "deployed";
    entry.receiptBlock = receipt.blockNumber;
    save();
    return factory.attach(address).connect(signer);
  }

  function recordStep(key, data) {
    const current = state.steps[key] || {};
    state.steps[key] = { ...current, ...data, updatedAt: new Date().toISOString() };
    save();
  }

  return {
    file,
    deploy,
    recordStep,
    snapshot: () => JSON.parse(JSON.stringify(state)),
    close: releaseLock
  };
}

module.exports = { openDeploymentJournal };
