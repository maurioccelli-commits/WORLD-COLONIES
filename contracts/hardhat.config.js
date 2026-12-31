require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");

const devnetChainId = Number(process.env.WORLD_COLONIES_DEVNET_CHAIN_ID || 31338);
const accounts = process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [];
const forkEthereumSepolia = process.env.HARDHAT_FORK_ETHEREUM_SEPOLIA === "true";
const forkWorldChainMainnet = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true";
const forkWorldChainSepolia = process.env.HARDHAT_FORK_WORLDCHAIN_SEPOLIA === "true";
if ([forkEthereumSepolia, forkWorldChainMainnet, forkWorldChainSepolia].filter(Boolean).length > 1) {
  throw new Error("Only one local fork mode may be enabled.");
}
const forkUrl = forkWorldChainMainnet
  ? (process.env.WORLDCHAIN_MAINNET_FORK_URL || process.env.WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public")
  : forkWorldChainSepolia
    ? (process.env.WORLDCHAIN_SEPOLIA_FORK_URL || process.env.WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public")
    : (process.env.ETHEREUM_SEPOLIA_FORK_URL || process.env.ETHEREUM_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com");
module.exports = {
  solidity: { version: "0.8.39", settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 300 }, viaIR: true } },
  networks: {
    hardhat: {
      // World Chain's public RPC does not expose historical hardfork activation metadata.
      // Pin the local fork EVM to Cancun, matching the Solidity compiler target.
      hardfork: "cancun",
      chains: {
        480: {
          // World Chain launched with Cancun semantics; provide the fork history Hardhat lacks.
          hardforkHistory: { cancun: 0 }
        }
      },
      chainId: forkWorldChainMainnet ? 480 : (forkWorldChainSepolia ? 4801 : (forkEthereumSepolia ? 11155111 : devnetChainId)),
      ...((forkEthereumSepolia || forkWorldChainMainnet || forkWorldChainSepolia) ? { forking: { url: forkUrl } } : {}),
      accounts: { mnemonic: "test test test test test test test test test test test junk", count: 20 }
    },
    worldchain: {
      url: process.env.WORLDCHAIN_RPC_URL || "https://worldchain-mainnet.g.alchemy.com/public",
      chainId: 480,
      accounts
    },
    worldchainSepolia: {
      url: process.env.WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public",
      chainId: 4801,
      accounts
    },
    ethereumSepolia: {
      url: process.env.ETHEREUM_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
      chainId: 11155111,
      accounts
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: devnetChainId,
      accounts: { mnemonic: "test test test test test test test test test test test junk", count: 20 }
    }
  }
};
