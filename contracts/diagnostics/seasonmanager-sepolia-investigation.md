# SeasonManager Sepolia deployment failure investigation

## Scope and safety

This investigation is read-only. It does not sign, submit, or broadcast transactions, deploy contracts, mint tokens, or change sale state. The original failed deployment source revision was `1b6dac455d2acde53f47447062fcc55a42da95ec`.

## Original failure

GitHub Actions run `51991933499` failed at `SeasonManager` deployment while Hardhat was estimating gas. The surfaced error was `ProviderError: execution reverted`; the log did not include revert data or a decoded reason.

The preceding MockWLD deployment and mint had already completed publicly. Recovery must therefore treat the network as partially deployed and must not blindly repeat those operations.

## Read-only findings

Diagnostic run `51993127910` initially established that the constructor request succeeds against the public Sepolia RPC. Follow-up runs tested the original ContractFactory request shape, nonce and fee variants, and historical block state.

- Run `51993613475`: the bare request, pending-nonce request, legacy gas-price request, and EIP-1559 request each passed three repeated estimates and calls on the local and public environments.
- Run `51993767053`: the original `ContractFactory.getDeployTransaction()` request with only the signer `from` field also passed, as did the normalized variants.
- Run `51994083261`: the original request was tested against the public RPC at the block immediately before and immediately after the failure timestamp (`2026-12-26T18:46:03Z`).

Historical Sepolia results:

| Probe | Block | Timestamp | Estimate gas | eth_call |
|---|---:|---:|---:|---|
| At/before failure | 38,881,669 | 2026-12-26T18:46:02Z | 5,250,714 | success; 23,756 bytes |
| First block after | 38,881,670 | 2026-12-26T18:46:04Z | 5,250,714 | success; 23,756 bytes |

The compiled initcode is 24,072 bytes and runtime bytecode is 23,756 bytes. Both are within the relevant EVM size limits; runtime has 820 bytes of headroom under EIP-170.

The diagnostic run and both CI workflows associated with it completed successfully.

## Assessment

The constructor failure could not be reproduced, including at the two adjacent historical blocks and with the original Hardhat request shape. The evidence makes a persistent constructor or bytecode-size defect unlikely. A transient RPC/provider response remains plausible, but is not proven. The available original error contains insufficient information to identify a definitive root cause.

## Required safeguards before any future deployment attempt

1. Do not rerun the original deployment script as-is: it creates and mints MockWLD before deploying SeasonManager.
2. First reconcile the existing public MockWLD address and mint transaction on the explorer.
3. Make the deployment process resumable/idempotent: accept a verified existing MockWLD address, verify its chain, bytecode, expected contract identity and minted balance, and skip both deployment and mint when already completed.
4. Persist each successful deployment/configuration transaction and contract address as it happens, so a later failure resumes from the last verified step rather than restarting.
5. Keep sales unstarted and do not perform another deployment until a separate review explicitly authorizes it.

No deployment or transaction was performed by these diagnostics. This report does not authorize a retry or a Mainnet action.
