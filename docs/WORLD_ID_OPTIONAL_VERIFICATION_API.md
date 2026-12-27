# WORLD COLONIES — Optional World ID verification API

**Status:** implementation specification; no backend endpoints or database have been deployed.
**Purpose:** record an optional Proof of Human result for a wallet without changing game access or economics.

## 1. Security boundaries

World App wallet authentication and World ID Proof of Human are separate checks.

- MiniKit wallet authentication establishes which World App wallet is using the session.
- Backend SIWE verification validates that authentication. Do not trust a wallet address posted by the browser.
- IDKit proves humanity. It does not authenticate the game wallet.
- The backend binds the proof to the authenticated wallet by setting the IDKit signal to that wallet and checking the resulting `signal_hash` against the server-derived expected signal.
- A verified status is informational only. It must never be read by contracts or game authorization logic.

## 2. Proposed endpoints

All endpoints use HTTPS. Authenticated endpoints require a secure, HttpOnly, SameSite session cookie and CSRF protection for state-changing requests.

### `POST /api/auth/nonce`

- Creates a cryptographically random, short-lived, single-use SIWE nonce.
- Returns the nonce and expiry only.
- Stores a hash of the nonce, creation time, expiry, and consumed state server-side.

### `POST /api/auth/verify`

- Accepts the MiniKit wallet-auth SIWE payload.
- Calls the supported `verifySiweMessage(payload, nonce)` helper from the pinned MiniKit SDK.
- Requires valid signature, expected World Chain domain/URI, chain ID 480, expected statement, nonce freshness, and single-use nonce.
- Creates a secure session bound to the verified wallet address.
- Does not set World ID status.

### `POST /api/world-id/rp-context`

- Requires an authenticated wallet session.
- Uses a fixed server-side action identifier: `world-colonies-proof-of-human-v1`.
- Calls the pinned server-side RP signing helper with the Developer Portal signing key.
- Returns only `rp_id`, `nonce`, `created_at`, `expires_at`, and `signature`.
- The client cannot choose an arbitrary action, signal, RP ID, or signing key.

### `POST /api/world-id/verify`

- Requires the same authenticated wallet session used to request the RP context.
- Accepts the complete IDKit response unchanged (request body limit at least 400 KB to support legacy ProveKit payloads).
- Requires `environment === "production"`, the expected fixed action, and the exact outstanding nonce/RP context issued to this session.
- Forwards the complete IDKit result to `POST https://developer.world.org/api/v4/verify/{rp_id}` without remapping proof fields.
- Requires the Developer Portal response to report `success === true` and `environment === "production"`. Accept `proof_of_human` as the current credential; accept legacy `orb` only if the Mini App's pinned IDKit request explicitly enables and product policy approves legacy fallback.
- Derives the expected signal from the authenticated wallet address and compares it to the response signal hash using the documented Keccak `hash_to_field` rule (Keccak-256, interpreted as uint256, shifted right 8 bits, encoded as 32 bytes). Do not use SHA3-256.
- Atomically records the verified wallet, action-scoped nullifier, verification timestamp, and `expires_at_min`. Reject a nullifier already used for that action.
- Returns only a minimal success/status response; do not return raw proof material or personal data.

### `GET /api/world-id/status`

- Requires an authenticated wallet session.
- Returns `unverified`, `verified`, or `expired`, plus a verification timestamp and minimum-validity timestamp where applicable.
- Never returns a nullifier, raw proof, signing key, or private World ID information.

## 3. Database model

Use the production application database (PostgreSQL recommended). Do not persist IDKit proof payloads after verification.

Suggested table:

```sql
CREATE TABLE world_id_verifications (
  wallet_address BYTEA NOT NULL,
  action TEXT NOT NULL,
  nullifier NUMERIC(78, 0) NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at_min TIMESTAMPTZ,
  rp_id TEXT NOT NULL,
  protocol_version TEXT NOT NULL,
  PRIMARY KEY (wallet_address, action),
  UNIQUE (nullifier, action),
  CHECK (octet_length(wallet_address) = 20)
);
```

Normalize wallet addresses to 20 raw bytes before storage. Convert the 256-bit nullifier to decimal without loss of precision. The unique constraints must be enforced by the database transaction, not by a prior SELECT alone.

If a proof expires, report `expired`; do not silently keep reporting a current verification. Any renewal strategy must use a World-supported fresh proof/session flow and a deliberate action/version policy.

## 4. Client flow

1. User opens the Mini App in World App and authenticates the wallet through MiniKit.
2. The player can skip World ID and play normally.
3. If the player chooses verification, the client requests a signed RP context from the backend.
4. The client runs IDKit Core 4.x `IDKit.request(...).preset(proofOfHuman({ signal: walletAddress }))` in the production environment.
5. The client submits the complete result to the authenticated verification endpoint.
6. Only after backend verification succeeds does the UI show the informational verified state.

There is no gameplay reward, access unlock, fee discount, priority, score adjustment, or economic effect after step 6.

## 5. Required security tests

- No session, invalid session, expired session, or wrong wallet cannot obtain RP context or submit verification.
- A client-supplied wallet address different from the authenticated wallet is rejected.
- Invalid, altered, expired, wrong-action, wrong-RP, wrong-nonce, staging, or simulator proofs are rejected.
- Signal hash must match the authenticated wallet address.
- Replayed nonce and reused action-scoped nullifier are rejected atomically.
- Duplicate verification requests racing concurrently cannot create two records.
- Oversized proof payloads up to the documented legacy maximum are accepted without truncation; payloads above the configured hard limit are rejected safely.
- Backend outage or World verification API outage leaves the user unverified but does not block gameplay.
- Verified and unverified sessions produce identical contract calls, prices, balances, production, combat, ranking, eligibility and prizes.
- No IDKit state is included in smart-contract calldata or game permission checks.

## 6. Deployment prerequisites

- World Developer Portal Mini App registration and World ID RP registration.
- Production `app_id`, `rp_id`, and signing key.
- Signing key stored only in the backend secret manager.
- HTTPS backend origin and secure session-cookie configuration.
- Production PostgreSQL database and migrations.
- Rate limits on nonce, RP context, and proof verification endpoints.
- Monitoring for invalid proofs, duplicate nullifiers, verification API failures, and expired status.
- Staging simulator tests separated from production credentials and production environment.
