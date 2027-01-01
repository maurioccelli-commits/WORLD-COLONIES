const SAFE_ABI = [
  "function getOwners() view returns(address[])",
  "function getThreshold() view returns(uint256)",
  "function getModulesPaginated(address,uint256) view returns(address[],address)"
];

function assertAddress(address, ethers, label) {
  if (!ethers.isAddress(address) || address.toLowerCase() === ethers.ZeroAddress.toLowerCase()) {
    throw new Error(label + " debe ser una dirección EVM válida y no nula.");
  }
}

async function validateAdminOwner({ address, provider, ethers, ownerType = "auto" }) {
  assertAddress(address, ethers, "ADMIN_OWNER_ADDRESS");
  if (!["auto", "eoa", "safe", "smart-account"].includes(ownerType)) {
    throw new Error("ADMIN_OWNER_TYPE debe ser auto, eoa, safe o smart-account.");
  }
  const code = await provider.getCode(address);
  const hasCode = code !== "0x";
  if (ownerType === "eoa") {
    if (hasCode) throw new Error("ADMIN_OWNER_TYPE=eoa pero ADMIN_OWNER_ADDRESS contiene bytecode.");
    return { type: "eoa", codeHash: null };
  }
  if (ownerType === "smart-account") {
    if (!hasCode) throw new Error("ADMIN_OWNER_TYPE=smart-account pero ADMIN_OWNER_ADDRESS no tiene bytecode en esta red.");
    return { type: "smart-account", codeHash: ethers.keccak256(code) };
  }
  if (!hasCode) {
    if (ownerType === "safe") throw new Error("ADMIN_OWNER_TYPE=safe pero ADMIN_OWNER_ADDRESS no tiene bytecode.");
    return { type: "eoa", codeHash: null };
  }
  if (ownerType === "safe") {
    throw new Error("ADMIN_OWNER_ADDRESS debe identificar al EOA controlador; valide la Safe por separado con validateSafeController.");
  }
  throw new Error("ADMIN_OWNER_ADDRESS contiene bytecode; indique ADMIN_OWNER_TYPE=smart-account si corresponde.");
}

async function validateSafeController({ safeAddress, expectedSigner, provider, ethers }) {
  assertAddress(safeAddress, ethers, "ADMIN_SAFE_ADDRESS");
  assertAddress(expectedSigner, ethers, "ADMIN_SAFE_SIGNER_ADDRESS");
  const code = await provider.getCode(safeAddress);
  if (code === "0x") throw new Error("ADMIN_SAFE_ADDRESS no tiene bytecode en la red seleccionada.");
  const safe = new ethers.Contract(safeAddress, SAFE_ABI, provider);
  let owners, threshold, modules;
  try {
    [owners, threshold] = await Promise.all([safe.getOwners(), safe.getThreshold()]);
    [modules] = await safe.getModulesPaginated("0x0000000000000000000000000000000000000001", 10);
  } catch {
    throw new Error("ADMIN_SAFE_ADDRESS contiene bytecode pero no se pudo verificar como Safe.");
  }
  if (owners.length !== 1 || owners[0].toLowerCase() !== expectedSigner.toLowerCase() ||
      BigInt(threshold) !== 1n || modules.length !== 0) {
    throw new Error("La Safe debe tener exactamente como único owner a ADMIN_OWNER_ADDRESS, threshold 1 y ningún módulo habilitado.");
  }
  return { type: "safe", address: safeAddress, signer: owners[0], threshold: 1 };
}

module.exports = { validateAdminOwner, validateSafeController };
