# WORLD COLONIES — World App Mini App architecture

**Status:** approved product constraints; implementation plan, not production-ready.
**Target:** World App only, World Chain Mainnet (chainId 480).

## 1. Product boundary

WORLD COLONIES is exclusively a Mini App distributed and opened through World App.

- No standalone web application is a supported player product.
- No MetaMask, injected-browser-wallet, WalletConnect, or generic EIP-1193 fallback.
- The player wallet and transaction authorization come from the World App environment through MiniKit.
- If opened outside World App, show a clear "Open in World App" unavailable state. Do not silently fall back to browser wallet flows.
- A static preview may be used internally for visual development, but it is not a supported game client and must not expose live wallet actions.

## 2. Two equal participation modes

World ID humanity verification is optional. Both modes can access the same game and use the same wallet-connected gameplay.

| Capability | World ID verified | Not verified |
|---|---:|---:|
| Open and play the Mini App | Yes | Yes |
| Buy parcels and avatars | Same rules | Same rules |
| Produce and claim | Same rules | Same rules |
| Attack, defend and upgrade | Same rules | Same rules |
| Ranking and prize eligibility | Same rules | Same rules |
| Token balances, transfers and market | Same rules | Same rules |

World ID status MUST NOT affect token balances, production, combat strength, defense, upgrades, ranking score, eligibility, purchase price, prize allocation, withdrawals, or any other economic/gameplay parameter. It MUST NOT create a hidden priority or a separate class of player.

Verification only records that the user completed the configured World ID humanity proof. It is an identity signal, not a game advantage and not a prerequisite for participation.

## 3. Separate responsibilities

- **MiniKit:** World App environment detection, wallet authentication/provider access, transaction submission and World App command responses.
- **IDKit 4.x:** optional World ID proof request and client-side proof flow. Use the current `@worldcoin/idkit-core` JavaScript SDK for the existing non-React client unless the frontend is migrated to React.
- **Backend:** generate/authorize IDKit RP requests with `@worldcoin/idkit-core/signing`, verify submitted proof payloads server-side against the World Developer Portal verification endpoint, enforce the expected production environment and action/nonce/expiry/replay protections, and store only the minimum verification status required.
- **Smart contracts:** remain the source of truth for assets, balances, production, combat, ranking, eligibility and prizes. World ID status must not be added as a gate to those game contracts.

A client-side "verified" flag is never proof. Backend verification must succeed before the backend records a verified status. Do not store raw proof material longer than required for verification; do not request or store personal identity data.

## 4. World Chain transaction flow

- Production chain is World Chain Mainnet, chainId 480. Do not silently switch the player to Sepolia or another chain.
- Use MiniKit native transaction submission inside World App.
- For parcel purchases, encode the exact WLD allowance and `buyLands(ids)` call in the same native atomic batch: approve only the exact total, then call the sale contract once.
- Keep the contract-side `buyLands` maximum of 100 IDs and all existing validation/revert semantics.
- Apply the same native transaction adapter to other player-paid actions only after each action's ABI, value, gas sponsorship and confirmation semantics have been reviewed.
- Treat MiniKit's returned user-operation hash as a userOpHash, not as a conventional transaction hash. The Developer Portal `GET https://developer.world.org/api/v2/minikit/userop/{user_op_hash}` returns `pending`, `success`, or `failed`, with `transaction_hash` populated when available. Never show success from submission alone. For the current vanilla-JS client, implement bounded polling of this documented endpoint (or a separately validated supported receipt adapter); on timeout/unknown state, reconcile the intended on-chain state before retrying.
- Prevent duplicate submissions while a command is pending. On timeout/unknown receipt, reconcile on-chain state before allowing a retry.
- Do not assume World App gas sponsorship is guaranteed for this third-party Mini App. Record who pays, limits and failure behavior before enabling production actions.

## 5. No external-wallet fallback

The first migration slice now uses a pinned MiniKit SDK import and World App provider only:
- `web/modules/world-app.js` loads `@worldcoin/minikit-js@2.0.3`, checks `MiniKit.isInWorldApp()` first, initializes MiniKit only inside World App, and obtains `getWorldAppProvider()` only after the environment check passes.
- Outside World App, the adapter displays an unavailable screen and does not expose a browser-wallet fallback.
- `web/modules/wallet.js` requests the account through the World App provider and refuses any chain other than World Chain Mainnet (480). It no longer calls `window.ethereum`, `wallet_switchEthereumChain`, or `wallet_addEthereumChain`.
- `web/config.js` now targets chainId 480 and the World Chain Mainnet RPC.

The adapter still uses the World App SDK's provider bridge for ethers reads and supported single-call actions. Parcel and avatar purchase handlers now build explicit atomic MiniKit batches; the global purchase-ready flag remains false until the World App device and Developer Portal permission checks pass. This is not a MetaMask/EIP-1193 fallback: the provider is obtained exclusively from `getWorldAppProvider()` after the World App environment check.

**SDK payload contract resolved against the pinned package source:** `@worldcoin/minikit-js@2.0.3` exports `MiniKitSendTransactionOptions` with required `transactions: CalldataTransaction[]` and required `chainId`. Each calldata transaction uses `{ to, data, value? }`; the v2 response is `{ executedWith: 'minikit', data: { userOpHash, status, version, from, timestamp } }`. The source also retains deprecated v1 compatibility types (`transaction` / `address`), which explains the stale npm README example. The current official migration guide and the package's v2 source agree on `transactions` / `to` / `data`. Use only the v2 shape for the Mini App. Source inspected: `worldcoin/minikit-js` commit `13621e5b93ac85df348db97cd5b423341c174342`, `packages/core/src/commands/send-transaction/types.ts` and `.../index.ts`. This resolves the type-level discrepancy; it does **not** replace a real World App test. Do not enable purchases or ship a two-step approval fallback.

The old Render static preview and inherited HTML client are development artifacts only. A browser opening them outside World App receives the unavailable state; no standalone web wallet route is supported.

## 6. Configuration and security

- World App Developer Portal app configuration and contract/token permissions must be completed for the production Mini App.
- Mainnet addresses and chain ID must be configured explicitly; zero/missing addresses fail closed.
- Use the IDKit 4.x `proofOfHuman({ signal })` preset for the optional humanity check, allowing legacy fallback only if the product chooses to accept both current and legacy Proof of Human credentials. Pin the exact package and test it against the World App versions targeted by the Mini App.
- Bind the proof signal to the authenticated World App wallet address. The backend must independently derive the expected signal from the authenticated wallet session and compare the proof's signal hash using World’s documented Keccak `hash_to_field` rule; never trust a client-supplied wallet address by itself.
- Authenticate the wallet separately using MiniKit wallet authentication and backend SIWE verification before issuing RP context. Wallet authentication and World ID proof completion remain two distinct states.
- IDKit `app_id` and `rp_id` come from the World ID Developer Portal. The RP signing key is a backend secret and must never be placed in `web/config.js`, frontend code, repository files, or client logs.
- Use dedicated backend endpoints for authenticated RP signature issuance and proof verification. Bind proof requests to a fixed action identifier and a fresh, single-use nonce with expiry. Never generate RP signatures in the client.
- Forward the complete IDKit result to `POST https://developer.world.org/api/v4/verify/{rp_id}` without remapping fields. In production, require the result and verification response environment to be `production`; reject staging/simulator proofs.
- Enforce uniqueness/replay policy server-side using the action-scoped nullifier and an atomic database uniqueness constraint. Store the nullifier as an exact 256-bit value (e.g. decimal `NUMERIC(78,0)` in PostgreSQL).
- Store a minimal wallet-to-verified status, proof expiry lower bound and necessary anti-replay/audit metadata. Do not retain raw proofs unnecessarily. Verification status must not be exposed as a gameplay multiplier or contract authorization.
- Keep pause controls, module controls, contract invariants and player-funded gas rules independent from World ID.

## 7. Implementation sequence and acceptance tests

1. **Partially implemented:** MiniKit-only World App bootstrap and World App provider authentication. Still requires an in-World-App device test.
2. **Implemented at SDK/type level:** SDK pinned to `@worldcoin/minikit-js@2.0.3`; the v2 `transactions` payload and `to`/`data` fields were checked against the package source and migration guide. This does not replace a physical World App test.
3. **Implemented on the research branch:** atomic batch submission, Developer Portal UserOperation polling, and successful on-chain receipt confirmation through the World App-backed ethers provider.
4. **Implemented on the research branch:** parcel purchase sends exact `approve` + `buyLands(ids)` in one atomic World App batch; avatar purchase sends exact `approve` + `buyAvatars(quantity)` in one atomic batch. Both verify the corresponding sale event from the expected contract address.
5. Add optional IDKit request UI and a backend proof-verification service. The "Not now" path must remain fully playable.
6. Add regression tests proving that verified and unverified states produce identical game permissions, prices, production, combat, ranking and rewards.
7. Validate World App Developer Portal permissions, Mainnet chain 480, supported token/contract entrypoints, receipt polling, sponsorship availability and error recovery.

Acceptance conditions:
- Outside World App: no wallet connection and no live player transaction path.
- Inside World App without World ID: complete gameplay remains available.
- Inside World App with valid World ID: gameplay state and all economic/gameplay outputs are identical to the unverified mode.
- Invalid, expired, replayed or backend-unverified World ID proofs never set the verified status.
- A parcel purchase either completes as one atomic batch or has no on-chain effect; the UI never reports success from a submitted hash alone.
- No production deployment, public transaction, or real-fund operation is part of this implementation work without separate explicit authorization.

## 8. Current implementation status and remaining gaps

Implemented on the research branch:
- World App-only MiniKit bootstrap using `@worldcoin/minikit-js@2.0.3`.
- Environment gate via `MiniKit.isInWorldApp()`.
- World App provider via `getWorldAppProvider()`; no injected-wallet or browser fallback.
- Chain guard fixed to World Chain Mainnet (480), with no automatic network switching.
- Static validator assertions that the wallet source has no `window.ethereum` or external chain-switch methods.
- Fail-closed guards keep parcel and avatar purchases disabled until the native atomic batch path is verified.
- Parcel purchases have a browser-local fail-closed journal: records are persisted before MiniKit submission, the returned `userOpHash` is persisted immediately, and unresolved entries block retries. Reconciliation checks the Developer Portal UserOperation status, transaction receipt, buyer/season/IDs, individual purchase events, batch summary and 70/20/10 distribution. Invalid/corrupt journal rows, unknown statuses, duplicate IDs and batches over 25 are rejected; regression tests cover these cases. This is not cross-device or server-side durability.
- Added `web/modules/world-transactions.js`: validates the v2 `{ chainId: 480, transactions: [{ to, data, value? }] }` payload, requires `executedWith === 'minikit'`, validates `data.userOpHash`, polls the documented Developer Portal UserOperation endpoint, then waits for a successful on-chain receipt via the World App-backed ethers provider. Reverted, missing, or timed-out receipts fail closed.
- Added isolated Node tests for the exact v2 payload, successful on-chain receipt, reverted and pending receipts, invalid calldata, and rejection outside World App; the web validator runs these tests and checks atomic purchase wiring.

Not yet implemented or verified:
- Real World App device testing of SDK initialization, wallet auth, atomic parcel/avatar purchases, Developer Portal allowlists, and gas/permission behavior.
- Production-grade recovery across devices/sessions. The current parcel journal is browser-local `localStorage`, scoped by wallet and season; it validates stored records and blocks on malformed data, but it is not server-side and can be lost if browser storage is cleared. A `prepared` record created before MiniKit returns a `userOpHash` remains blocked and needs manual on-chain reconciliation. Do not enable purchases on the strength of this local journal alone.
- World Developer Portal app registration, domain/contract/token permissions and production configuration.
- IDKit client request flow, backend RP-signature endpoint, proof verification endpoint, and durable minimal verification-status storage.
- Automated tests for verified/unverified gameplay parity.

The static validator is not a substitute for testing inside World App. No production contracts are configured in `web/config.js`; the chain target being set to 480 does not mean contracts have been deployed or any Mainnet action is enabled.

## 9. MiniKit write migration status — 26/12/2026

The research branch now routes every implemented player and EOA-admin contract write through `web/modules/world-transactions.js`. Contract objects used by the UI are provider/read-only objects; no write path relies on an ethers-connected signer. The adapter sends the v2 MiniKit `transactions` array on chain 480, requires native MiniKit execution, obtains the UserOperation hash, polls the Developer Portal UserOperation endpoint, and waits for a successful transaction receipt.

Migrated write actions:
- PlayerRegistry: `register`.
- ERC-20 WLD: exact `approve` for land/avatar sale and `approve(0)` revocations.
- SeasonalLandSale: `buyLands` (including single-parcel path).
- CombatAvatarSale: `buyAvatars`.
- ProductionEngine: `claimProduction` in batches of up to 50 parcel IDs.
- CombatEngine: `assignAttack`, `setDefenseReserve`, `attack`.
- LandProgression: `upgradeLand`.
- MerklePrizeVault: `publishMerkleRoot`, `finalizeSeason`, `claimPrize`, `sweepExpiredPrizes`.
- AdminAssetController: `grantLand`, `grantAvatars`.
- SeasonManager and sale contracts: season creation, module/global pause controls, opening land/avatar sales, and sale start/resume operations.
- EOA administration sends a set of related calls in one MiniKit request. The Safe 2-of-3 path remains an export for Safe Transaction Builder and is not represented as a MiniKit single-signer operation.

The static web validator now checks the MiniKit wiring for player registration, parcel upgrades/revocations, avatar revocations, production claims, combat actions, season finalization, rewards and administrative batches, and rejects signer-bound contract instances in the relevant modules. Adapter tests cover both batch payloads and individual encoded contract calls. Contracts CI on commit `eb80ea374350fff95f1aab5a1c307e5dbd7a9066` passed for push (run [#51888814021](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51888814021)) and pull request (run [#51888817704](https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51888817704)). Later commits add the season-creation guard, README status, and extra static assertions; those exact later commits still require a fresh CI run.

### Developer Portal permission preparation

After the contracts are deployed and their Mainnet addresses are independently verified, configure the Mini App on World Chain Mainnet (chain ID 480) with the following contract entrypoints. Do not whitelist zero addresses, Sepolia addresses, or unverified addresses.

| Contract | Entry points used by the Mini App |
|---|---|
| PlayerRegistry | `register` |
| WLD token | `approve` |
| SeasonalLandSale | `buyLands`, `startSale`, `resumeSale` |
| CombatAvatarSale | `buyAvatars`, `startSale`, `resumeSale` |
| ProductionEngine | `claimProduction` |
| CombatEngine | `assignAttack`, `setDefenseReserve`, `attack` |
| LandProgression | `upgradeLand` |
| MerklePrizeVault | `publishMerkleRoot`, `finalizeSeason`, `claimPrize`, `sweepExpiredPrizes` |
| AdminAssetController | `grantLand`, `grantAvatars` |
| SeasonManager | `createSeason`, `setModuleState`, `setEmergencyPause`, `openLandSales`, `openAvatarSales` |

The WLD token and all deployed sale/engine/controller addresses must be entered using the actual deployment manifest. This client uses ERC-20 `approve` calls; do not enable Permit2 permissions unless the final transaction flow is deliberately changed to use Permit2. After allowlisting, test one controlled player registration, one low-value approved action, and one atomic `approve + buyLands` operation in World App. Verify the actual UserOperation, receipt, emitted events, and whether the operation is sponsored or asks the user for WLD. Keep `WC_WORLD_APP_BATCH_READY=false` until that acceptance test passes.

Still outside repository-only completion: contract deployment and verified addresses, the production HTTPS Mini App URL, Developer Portal registration/permissions, physical World App acceptance tests, and optional IDKit backend/UI. No public deployment or transaction was performed as part of this migration.
