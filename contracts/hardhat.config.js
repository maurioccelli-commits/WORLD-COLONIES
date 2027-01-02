require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

const devnetChainId = Number(process.env.WORLD_COLONIES_DEVNET_CHAIN_ID || 31338);
// Deployment and verification scripts use the deployer key only. Keep lifecycle/finalizer keys script-scoped.
const signerPrivateKey = process.env.DEPLOYER_PRIVATE_KEY;
const accounts = signerPrivateKey ? [signerPrivateKey] : [];
const forkWorldChainMainnet = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true";
module.exports = {
  solidity: { version: "0.8.39", settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 300 }, viaIR: true } },
  networks: {
    hardhat: {
      // Mainnet fork simulation is local-only; never broadcasts to World Chain.
      hardfork: "cancun",
      chains: { 480: { hardforkHistory: { cancun: 0 } } },
      chainId: forkWorldChainMainnet ? 480 : devnetChainId,
      ...(forkWorldChainMainnet ? {
        forking: {
          url: process.env.WORLDCHAIN_MAINNET_FORK_URL || process.env.WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public"
        }
      } : {}),
      accounts: { mnemonic: "test test test test test test test test test test test junk", count: 20 }
    },
    worldchain: {
      url: process.env.WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public",
      chainId: 480,
      accounts
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: devnetChainId,
      accounts: { mnemonic: "test test test test test test test test test test test junk", count: 20 }
    }
  }
};
