// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ICombatLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function landCountOf(address account) external view returns (uint256);
}

interface ICombatSeasonManager {
    function isCombatActive(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface ICombatProduction {
    function pendingProduction(uint256 landId) external view returns (uint256 hoursProduced, uint256 amount);
    function settleForCombat(uint256 landId) external returns (address landOwner, uint256 amount);
}

interface ICombatSeasonToken {
    function lockEligible(address account, uint256 amount) external;
    function unlockEligible(address account, uint256 amount) external;
    function moveLockedEligible(address from, address to, uint256 amount) external;
}

interface ICombatForceAllocation {
    function beginAttack(address attacker, uint256 landId, uint256 attackTokens)
        external
        returns (address defender, uint256 defenseSnapshot);
    function finishAttack(address attacker, uint256 landId, uint256 attackTokens) external;
}

interface IRandomnessProvider {
    /// @dev Must return a unique request ID and fulfill asynchronously through the consumer callback.
    function requestRandomness(uint256 userRequestId) external returns (uint256 requestId);
}

/// @notice Asynchronous combat engine. The randomness provider is immutable and must be independently verified.
contract CombatEngine is ReentrancyGuard {
    uint256 public constant ATTACK_WINDOW = 6 hours;
    uint8 public constant MAX_ATTACKS_PER_WINDOW = 5;
    uint256 public constant BPS = 10_000;

    struct Attack {
        address attacker;
        address defender;
        uint256 landId;
        uint256 escrowedAmount;
        uint256 attackTokens;
        uint256 defenseSnapshot;
        uint64 requestedAt;
        uint256 requestId;
        uint16 successChanceBps;
        bool pending;
    }

    ICombatLand public immutable landNFT;
    ICombatSeasonManager public immutable seasonManager;
    ICombatProduction public immutable productionEngine;
    ICombatSeasonToken public immutable seasonToken;
    ICombatForceAllocation public immutable forceAllocation;
    IRandomnessProvider public immutable randomnessProvider;
    uint256 public immutable seasonId;
    uint16 public immutable minChanceBps;
    uint16 public immutable maxChanceBps;
    uint16 public immutable stealBps;
    uint64 public immutable randomnessTimeout;

    uint256 public nextAttackId = 1;
    mapping(uint256 => Attack) public attacks;
    mapping(uint256 => uint256) public requestToAttack;
    mapping(uint256 => bool) public requestIdUsed;
    mapping(address => uint256) public attackWindowOf;
    mapping(address => uint8) public attacksUsedInWindow;

    error ZeroAddress();
    error InvalidConfiguration();
    error SeasonNotActive();
    error InvalidTarget();
    error AttackerNeedsLand();
    error NoPendingProduction();
    error AttackLimitReached();
    error TooCloseToSeasonEnd();
    error UnknownAttack();
    error RandomnessTooEarly();
    error NotRandomnessProvider();

    event AttackRequested(
        uint256 indexed attackId,
        uint256 indexed requestId,
        address indexed attacker,
        address defender,
        uint256 landId,
        uint256 escrowedAmount,
        uint256 attackTokens,
        uint256 defenseSnapshot,
        uint16 successChanceBps
    );
    event AttackResolved(
        uint256 indexed attackId,
        bool success,
        uint256 randomValue,
        uint256 stolenAmount,
        uint256 returnedAmount
    );
    event AttackExpired(uint256 indexed attackId, uint256 returnedAmount);
    event AttackCancelledAtSeasonEnd(uint256 indexed attackId, uint256 returnedAmount);
    event LateRandomnessIgnored(uint256 indexed requestId);

    constructor(
        address landNFT_,
        address seasonManager_,
        address productionEngine_,
        address seasonToken_,
        address forceAllocation_,
        address randomnessProvider_,
        uint256 seasonId_,
        uint16 minChanceBps_,
        uint16 maxChanceBps_,
        uint16 stealBps_,
        uint64 randomnessTimeout_
    ) {
        if (
            landNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            productionEngine_ == address(0) ||
            seasonToken_ == address(0) ||
            forceAllocation_ == address(0) ||
            randomnessProvider_ == address(0)
        ) revert ZeroAddress();
        if (
            minChanceBps_ == 0 ||
            minChanceBps_ > maxChanceBps_ ||
            maxChanceBps_ > BPS ||
            stealBps_ == 0 ||
            stealBps_ > BPS ||
            randomnessTimeout_ == 0
        ) revert InvalidConfiguration();

        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ICombatSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress != seasonToken_ || endTime <= startTime) revert InvalidConfiguration();

        landNFT = ICombatLand(landNFT_);
        seasonManager = ICombatSeasonManager(seasonManager_);
        productionEngine = ICombatProduction(productionEngine_);
        seasonToken = ICombatSeasonToken(seasonToken_);
        forceAllocation = ICombatForceAllocation(forceAllocation_);
        randomnessProvider = IRandomnessProvider(randomnessProvider_);
        seasonId = seasonId_;
        minChanceBps = minChanceBps_;
        maxChanceBps = maxChanceBps_;
        stealBps = stealBps_;
        randomnessTimeout = randomnessTimeout_;
    }

    /// @notice Starts an attack and locks the target parcel's currently unclaimed production.
    /// @dev Windows are UTC-aligned six-hour windows. Requests too close to season end are rejected.
    function attack(uint256 landId, uint256 attackTokens) external nonReentrant returns (uint256 attackId) {
        if (!seasonManager.isCombatActive(seasonId)) revert SeasonNotActive();

        address defender = landNFT.ownerOf(landId);
        if (defender == msg.sender) revert InvalidTarget();
        if (landNFT.landCountOf(msg.sender) == 0) revert AttackerNeedsLand();

        (, , uint64 seasonEnd) = seasonManager.seasons(seasonId);
        if (block.timestamp + randomnessTimeout >= seasonEnd) revert TooCloseToSeasonEnd();

        uint256 window = block.timestamp / ATTACK_WINDOW;
        if (attackWindowOf[msg.sender] != window) {
            attackWindowOf[msg.sender] = window;
            attacksUsedInWindow[msg.sender] = 0;
        }
        if (attacksUsedInWindow[msg.sender] >= MAX_ATTACKS_PER_WINDOW) revert AttackLimitReached();
        attacksUsedInWindow[msg.sender] += 1;

        (uint256 pendingHours, uint256 pendingAmount) = productionEngine.pendingProduction(landId);
        // Require at least one full production hour to avoid repeated dust attacks between blocks.
        if (pendingHours == 0 || pendingAmount == 0) revert NoPendingProduction();

        (address settledOwner, uint256 settledAmount) = productionEngine.settleForCombat(landId);
        if (settledOwner != defender || settledAmount != pendingAmount) revert NoPendingProduction();

        (address allocatedDefender, uint256 defenseSnapshot) =
            forceAllocation.beginAttack(msg.sender, landId, attackTokens);
        if (allocatedDefender != defender) revert InvalidTarget();

        // Each assigned token contributes one force point; this probability curve remains configurable.
        uint256 chance = Math.mulDiv(attackTokens, BPS, attackTokens + defenseSnapshot);
        if (chance < minChanceBps) chance = minChanceBps;
        if (chance > maxChanceBps) chance = maxChanceBps;

        seasonToken.lockEligible(defender, settledAmount);

        attackId = nextAttackId++;
        attacks[attackId] = Attack({
            attacker: msg.sender,
            defender: defender,
            landId: landId,
            escrowedAmount: settledAmount,
            attackTokens: attackTokens,
            defenseSnapshot: defenseSnapshot,
            requestedAt: uint64(block.timestamp),
            requestId: 0,
            successChanceBps: uint16(chance),
            pending: true
        });

        uint256 requestId = randomnessProvider.requestRandomness(attackId);
        if (requestId == 0 || requestIdUsed[requestId]) revert InvalidConfiguration();
        requestIdUsed[requestId] = true;
        requestToAttack[requestId] = attackId;
        attacks[attackId].requestId = requestId;

        _emitAttackRequested(attackId, requestId);
    }

    function _emitAttackRequested(uint256 attackId, uint256 requestId) internal {
        Attack storage a = attacks[attackId];
        emit AttackRequested(
            attackId,
            requestId,
            a.attacker,
            a.defender,
            a.landId,
            a.escrowedAmount,
            a.attackTokens,
            a.defenseSnapshot,
            a.successChanceBps
        );
    }

    /// @notice Called only by the configured randomness provider after proof verification.
    function fulfillRandomness(uint256 requestId, uint256 randomWord) external nonReentrant {
        if (msg.sender != address(randomnessProvider)) revert NotRandomnessProvider();
        uint256 attackId = requestToAttack[requestId];
        if (attackId == 0) {
            emit LateRandomnessIgnored(requestId);
            return;
        }

        delete requestToAttack[requestId];
        Attack storage a = attacks[attackId];
        if (!a.pending) {
            emit LateRandomnessIgnored(requestId);
            return;
        }
        a.pending = false;

        if (block.timestamp >= uint256(a.requestedAt) + randomnessTimeout) {
            seasonToken.unlockEligible(a.defender, a.escrowedAmount);
            forceAllocation.finishAttack(a.attacker, a.landId, a.attackTokens);
            emit AttackExpired(attackId, a.escrowedAmount);
            return;
        }

        (, , uint64 seasonEnd) = seasonManager.seasons(seasonId);
        if (block.timestamp >= seasonEnd) {
            seasonToken.unlockEligible(a.defender, a.escrowedAmount);
            forceAllocation.finishAttack(a.attacker, a.landId, a.attackTokens);
            emit AttackCancelledAtSeasonEnd(attackId, a.escrowedAmount);
            return;
        }

        bool success = randomWord % BPS < a.successChanceBps;
        uint256 stolenAmount;
        uint256 returnedAmount = a.escrowedAmount;
        if (success) {
            stolenAmount = Math.mulDiv(a.escrowedAmount, stealBps, BPS);
            if (stolenAmount == 0) stolenAmount = 1;
            if (stolenAmount > a.escrowedAmount) stolenAmount = a.escrowedAmount;
            returnedAmount = a.escrowedAmount - stolenAmount;
            seasonToken.moveLockedEligible(a.defender, a.attacker, stolenAmount);
        }
        if (returnedAmount != 0) seasonToken.unlockEligible(a.defender, returnedAmount);
        forceAllocation.finishAttack(a.attacker, a.landId, a.attackTokens);

        emit AttackResolved(attackId, success, randomWord, stolenAmount, returnedAmount);
    }

    /// @notice Releases escrow when the provider does not fulfill within the configured timeout.
    /// @dev The consumed attack attempt is not refunded; late provider callbacks are ignored.
    function expireAttack(uint256 attackId) external nonReentrant {
        Attack storage a = attacks[attackId];
        if (!a.pending) revert UnknownAttack();
        if (block.timestamp < uint256(a.requestedAt) + randomnessTimeout) revert RandomnessTooEarly();

        a.pending = false;
        delete requestToAttack[a.requestId];
        seasonToken.unlockEligible(a.defender, a.escrowedAmount);
        forceAllocation.finishAttack(a.attacker, a.landId, a.attackTokens);
        emit AttackExpired(attackId, a.escrowedAmount);
    }

    function currentAttackWindow(address player) external view returns (uint256) {
        return block.timestamp / ATTACK_WINDOW;
    }
}
