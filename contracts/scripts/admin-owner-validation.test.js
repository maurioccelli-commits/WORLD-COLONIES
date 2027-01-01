const assert = require("node:assert/strict");
const { validateAdminOwner, validateSafeController } = require("./admin-owner-validation");
const { ethers } = require("ethers");
const signer = "0x" + "1".repeat(40);
const safeAddress = "0x" + "2".repeat(40);
const code = "0x6001600055";
function provider(codeAtAddress, addressToCode = safeAddress) {
  return { getCode: async address => address.toLowerCase() === addressToCode.toLowerCase() ? codeAtAddress : "0x" };
}
function safeEthers(owners = [signer], threshold = 1n, modules = []) {
  return { ...ethers, Contract: class {
    async getOwners() { return owners; }
    async getThreshold() { return threshold; }
    async getModulesPaginated() { return [modules, ethers.ZeroAddress]; }
  }};
}
async function run() {
  const eoa = await validateAdminOwner({ address: signer, provider: provider("0x", signer), ethers, ownerType: "eoa" });
  assert.equal(eoa.type, "eoa");
  await assert.rejects(validateAdminOwner({ address: signer, provider: provider(code, signer), ethers, ownerType: "eoa" }), /contiene bytecode/);
  await assert.rejects(validateAdminOwner({ address: safeAddress, provider: provider(code), ethers, ownerType: "safe" }), /valide la Safe por separado/);
  await assert.rejects(validateSafeController({ safeAddress, expectedSigner: signer, provider: provider("0x"), ethers }), /no tiene bytecode/);
  const safe = await validateSafeController({ safeAddress, expectedSigner: signer, provider: provider(code), ethers: safeEthers() });
  assert.equal(safe.type, "safe");
  assert.equal(safe.signer, signer);
  await assert.rejects(validateSafeController({ safeAddress, expectedSigner: "0x" + "3".repeat(40), provider: provider(code), ethers: safeEthers() }), /único owner/);
  await assert.rejects(validateSafeController({ safeAddress, expectedSigner: signer, provider: provider(code), ethers: safeEthers([signer], 2n) }), /único owner/);
  await assert.rejects(validateSafeController({ safeAddress, expectedSigner: signer, provider: provider(code), ethers: safeEthers([signer], 1n, [safeAddress]) }), /único owner/);
  await assert.rejects(validateAdminOwner({ address: ethers.ZeroAddress, provider: provider("0x"), ethers, ownerType: "eoa" }), /válida y no nula/);
  console.log("Admin owner and Safe controller validation tests passed.");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
