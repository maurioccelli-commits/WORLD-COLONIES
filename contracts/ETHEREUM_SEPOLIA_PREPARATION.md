# Ethereum Sepolia preparation

This path is separate from the existing World Chain Sepolia path.

## Network identity

- Network: Ethereum Sepolia
- Chain ID: 11155111
- RPC environment variable: `ETHEREUM_SEPOLIA_RPC_URL`
- Default public RPC: `https://ethereum-sepolia-rpc.publicnode.com`
- Explorer: `https://sepolia.etherscan.io`

The existing `worldchainSepolia` network remains Chain ID 4801. Do not use its RPC or deployment command with an Ethereum Sepolia wallet.

## Commands

From `contracts/`:

- `npm run compile`
- `npm test`
- `npm run test:integration-workflow`
- `npm run deploy:ethereum-sepolia`
- `npm run verify:ethereum-sepolia`

The deployment entry point explicitly requires Chain ID 11155111. The verification entry point is read-only and also refuses a different chain ID.

## Owner and deployment roles

Set `ADMIN_OWNER_ADDRESS` to the intended public administrator address:

`0xB893c1812872C9fAae545c58212b26b5929B96f8`

The deployer is a separate transaction-signing account that pays deployment gas. The deployment script transfers the Ownable administration to `ADMIN_OWNER_ADDRESS` after wiring the contracts. The administrator address does not need to expose or provide its private key to this repository.

Never commit a private key or seed phrase. Do not put either in chat, source files, workflow logs, or a public repository. A local deployment requires a locally configured signer; use a dedicated test-only deployer account if one is needed.

## Safety status

- This is a testnet-only preparation.
- The deployment creates MockWLD; it does not use real WLD.
- Land and avatar sales remain stopped after deployment.
- No deployment or on-chain transaction is performed by these configuration changes.
- Do not run deployment until the configured RPC, deployer signer, owner address, gas estimate, and full regression suite have been checked.
