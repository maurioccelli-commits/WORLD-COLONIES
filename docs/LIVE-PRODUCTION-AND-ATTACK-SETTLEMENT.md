# Live production and attack-time settlement

Status: product rule approved; contract integration and regression tests remain to be verified.

## Continuous production

- Each parcel accrues production continuously as elapsed time passes at its effective production rate.
- Production is not granted in one-hour batches for gameplay reads or attacks.
- The map may display a live estimate, but that display is informational only. It does not reserve, freeze, or authorize a robbable balance.
- Keep CLY as an ERC-20 with 18 decimals. Do not round token balances merely to simplify ranking calculations.
- The game-ranking precision is separate from token precision; the agreed design direction is 6 decimal places for ranking calculations. Any conversion must be explicit and must not alter CLY balances.

## Attack execution is authoritative

When an attack transaction executes, the contract must calculate the target parcel's pending production through the execution timestamp, then determine the robbable pending balance at that same execution point.

The amount shown when the attacker opens or selects a parcel is not a snapshot and must never be trusted as the amount to steal.

Sequence:
1. The attacker inspects a parcel and sees an estimated pending balance.
2. Time passes while the attacker considers other targets.
3. The attacker submits an attack.
4. At execution, the contract accrues production through the current block timestamp and reads the then-current unclaimed pending balance.
5. The existing approved theft formula is applied only to that balance.

## Claim-before-attack race

If the defender successfully claims production before the attack transaction executes, that claimed amount is no longer pending and cannot be stolen. The attack transaction must recalculate state after the claim and may therefore steal zero.

Example: the interface showed 20.15 CLY when the attacker pressed Attack. The defender's claim is ordered first on-chain. When the attack executes, the pending balance is zero; the attacker steals zero, not the stale 20.15 CLY.

The reverse ordering is also naturally determined by chain execution order: if the attack executes first, it evaluates the pending balance at that point; a later claim can only claim what remains.

## Invariants

- Never steal future production.
- Never steal production already claimed or otherwise removed from the pending balance.
- Never freeze a parcel's production when a map item is viewed, selected, or an attack button is pressed.
- Calculate the robbable amount from contract state at attack execution, not from client input, cached indexer data, or an earlier RPC read.
- Preserve the already-approved theft formula and combat constraints; this document does not change them.
- An attack that otherwise satisfies combat rules may remain a valid combat attempt even when the robbable balance is zero. It must not award stolen tokens or theft-derived score when the amount stolen is zero.

## Required implementation checks

- Verify the parcel's production accumulator and last-accrual timestamp are updated atomically before the theft amount is calculated.
- Verify claim and attack use the same pending-production accounting and cannot double count the same accrual interval.
- Verify transaction ordering handles claim-before-attack and attack-before-claim correctly.
- Add regression tests for elapsed-time accrual between UI inspection and attack execution, claim-before-attack resulting in zero theft, and attack-before-claim leaving only the post-theft remainder claimable.
- Ensure ranking/indexing records only effective production claims and successful non-zero valid thefts according to the approved eligibility rules.
