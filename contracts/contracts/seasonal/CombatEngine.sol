// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ICombatLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function seasonOfLand(uint256 tokenId) external view returns (uint256);
}

interface ICombatSeasonManager {
    function owner() external view returns (address);
    function gameTimestamp() external view returns (uint64);
    function isCombatActive(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface ICombatProduction {
    function pendingProduction(uint256 landId) external view returns (uint256 hoursProduced, uint256 amount);
    function recordCombatLoot(uint256 landId, address attacker, uint256 amount) external returns (address landOwner, uint256 pendingBefore);
    function levelOf(uint256 landId) external view returns (uint8);
    function defenseBonusBpsOf(uint256 landId) external view returns (uint256);
}

interface ICombatForceAllocation {
    function beginAttack(address attacker, uint256 landId, uint256 attackTokens)
        external
        returns (address defender, uint256 defenseSnapshot);
    function finishAttack(address attacker, uint256 landId, uint256 attackTokens) external;
}

interface IAvatarShop {
    function consumeAvatar(address player) external returns (uint64 windowStart);
}

interface ICombatShield {
    function isShieldActive(uint256 landId) external view returns (bool);
}

interface ICombatObjective {
    function recordCombatResult(address attacker, address defender, bool attackerWon) external;
}

interface IAttackBoost {
    function lastBoostWindow(address player) external view returns (uint64);
    function activateForWindow(address player, uint64 windowStart) external;
    function consumeBoostForAttack(address player, uint64 windowStart) external returns (uint256);
}

/// @notice Immediate, deterministic combat. Each valid attack consumes one purchased avatar.
contract CombatEngine is ReentrancyGuard {
    uint256 public constant ATTACK_WINDOW = 6 hours;
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_ATTACK_TOKENS = 160 ether;

    ICombatLand public immutable landNFT;
    ICombatSeasonManager public immutable seasonManager;
    ICombatProduction public immutable productionEngine;
    ICombatForceAllocation public immutable forceAllocation;
    IAvatarShop public immutable avatarShop;
    ICombatShield public immutable shieldEngine;
    IAttackBoost public immutable attackBoostEngine;
    address public objectiveEngine;
    uint256 public immutable seasonId;

    struct AttackData {
        address attacker;
        address defender;
        uint64 windowStart;
        uint256 productionBeforeAttack;
        uint256 attackForceBps;
        uint256 defenseForceBps;
        bool success;
        uint256 stolenAmount;
    }

    mapping(address => mapping(uint256 => uint64)) public lastTargetWindow;

    error ZeroAddress();
    error InvalidConfiguration();
    error SeasonNotActive();
    error InvalidTarget();
    error WrongSeasonLand();
    error NoPendingProduction();
    error AttackWindowTargetAlreadyUsed();
    error InvalidAttackForce();
    error ShieldActive();
    error OnlySeasonOwner();
    error ObjectiveEngineAlreadyConfigured();
    error ForceDoesNotWin();
    error InvalidTargetLevel();

    event ObjectiveEngineConfigured(address indexed objectiveEngine);
    event AttackResolved(
        address indexed attacker,
        address indexed defender,
        uint256 indexed landId,
        uint64 windowStartedAt,
        uint256 productionBeforeAttack,
        uint256 attackForceBps,
        uint256 defenseForceBps,
        bool success,
        uint256 stolenAmount
    );

    constructor(
        address landNFT_,
        address seasonManager_,
        address productionEngine_,
        address seasonToken_,
        address forceAllocation_,
        address avatarShop_,
        address shieldEngine_,
        address attackBoostEngine_,
        uint256 seasonId_
    ) {
        if (
            landNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            productionEngine_ == address(0) ||
            seasonToken_ == address(0) ||
            forceAllocation_ == address(0) ||
            avatarShop_ == address(0) ||
            shieldEngine_ == address(0) ||
            attackBoostEngine_ == address(0)
        ) revert ZeroAddress();

        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ICombatSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress != seasonToken_ || endTime <= startTime) revert InvalidConfiguration();

        landNFT = ICombatLand(landNFT_);
        seasonManager = ICombatSeasonManager(seasonManager_);
        productionEngine = ICombatProduction(productionEngine_);
        forceAllocation = ICombatForceAllocation(forceAllocation_);
        avatarShop = IAvatarShop(avatarShop_);
        shieldEngine = ICombatShield(shieldEngine_);
        attackBoostEngine = IAttackBoost(attackBoostEngine_);
        seasonId = seasonId_;
    }

    function setObjectiveEngine(address engine) external {
        if (msg.sender != seasonManager.owner()) revert OnlySeasonOwner();
        if (objectiveEngine != address(0)) revert ObjectiveEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        (, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (seasonManager.gameTimestamp() >= startTime) revert SeasonNotActive();
        objectiveEngine = engine;
        emit ObjectiveEngineConfigured(engine);
    }

    /// @notice Resolves one attack immediately without activating a booster.
    function attack(uint256 landId, uint256 attackTokens) external nonReentrant returns (uint256) {
        return _attack(landId, attackTokens, false);
    }

    /// @notice Resolves one attack immediately and activates one booster charge for this window.
    function attackWithBooster(uint256 landId, uint256 attackTokens)
        external
        nonReentrant
        returns (uint256)
    {
        return _attack(landId, attackTokens, true);
    }

    /// @dev Attack and defense share the same level-based token cost for 100% base force.
    function _attack(uint256 landId, uint256 attackTokens, bool activateBooster)
        internal
        returns (uint256)
    {
        if (!seasonManager.isCombatActive(seasonId)) revert SeasonNotActive();
        if (attackTokens == 0 || attackTokens > MAX_ATTACK_TOKENS) revert InvalidAttackForce();
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();

        AttackData memory data;
        data.attacker = msg.sender;
        data.defender = landNFT.ownerOf(landId);
        if (data.defender == msg.sender) revert InvalidTarget();
        if (shieldEngine.isShieldActive(landId)) revert ShieldActive();

        data.windowStart = avatarShop.consumeAvatar(msg.sender);
        if (lastTargetWindow[msg.sender][landId] == data.windowStart) revert AttackWindowTargetAlreadyUsed();
        if (activateBooster && attackBoostEngine.lastBoostWindow(msg.sender) != data.windowStart) {
            attackBoostEngine.activateForWindow(msg.sender, data.windowStart);
        }
        uint256 boostBps = attackBoostEngine.consumeBoostForAttack(msg.sender, data.windowStart);

        (, data.productionBeforeAttack) = productionEngine.pendingProduction(landId);
        if (data.productionBeforeAttack == 0) revert NoPendingProduction();

        (address allocatedDefender, uint256 defenseTokens) =
            forceAllocation.beginAttack(msg.sender, landId, attackTokens);
        if (allocatedDefender != data.defender) revert InvalidTarget();

        uint8 targetLevel = productionEngine.levelOf(landId);
        uint256 fullForceCost = 10 ether * (uint256(1) << (targetLevel - 1));
        if (attackTokens > fullForceCost) revert InvalidAttackForce();
        data.attackForceBps = baseForceBps(targetLevel, attackTokens) + boostBps;
        data.defenseForceBps = _defenseForceBps(landId, defenseTokens);

        data.stolenAmount = _settleAndTransferLoot(msg.sender, landId, data);
        data.success = data.attackForceBps > data.defenseForceBps;
        if (objectiveEngine != address(0)) {
            ICombatObjective(objectiveEngine).recordCombatResult(data.attacker, data.defender, data.success);
        }
        lastTargetWindow[data.attacker][landId] = data.windowStart;
        forceAllocation.finishAttack(data.attacker, landId, attackTokens);
        _emitAttackResolved(landId, data);
        return data.stolenAmount;
    }

    function _emitAttackResolved(uint256 landId, AttackData memory data) internal {
        emit AttackResolved(
            data.attacker,
            data.defender,
            landId,
            data.windowStart,
            data.productionBeforeAttack,
            data.attackForceBps,
            data.defenseForceBps,
            data.success,
            data.stolenAmount
        );
    }

    /// @notice Shared base-force curve used by both attack and defense.
    /// @dev 10/20/40/80/160 tokens produce 100% at levels 1..5; force is capped at 100%.
    function baseForceBps(uint8 targetLevel, uint256 tokens) public pure returns (uint256) {
        if (targetLevel == 0 || targetLevel > 5) revert InvalidTargetLevel();
        uint256 fullForceCost = 10 ether * (uint256(1) << (targetLevel - 1));
        uint256 force = Math.mulDiv(tokens, BPS, fullForceCost);
        return force > BPS ? BPS : force;
    }

    function _defenseForceBps(uint256 landId, uint256 defenseTokens) internal view returns (uint256) {
        uint8 level = productionEngine.levelOf(landId);
        return baseForceBps(level, defenseTokens) + productionEngine.defenseBonusBpsOf(landId);
    }

    function _settleAndTransferLoot(address attacker, uint256 landId, AttackData memory data)
        internal
        returns (uint256 stolenAmount)
    {
        if (data.attackForceBps <= data.defenseForceBps) return 0;

        // R = P * 0.50 * (FA - FD) / FA. Only the stolen entitlement is minted;
        // the remainder stays pending on the parcel for subsequent attacks or its owner's claim.
        stolenAmount = Math.mulDiv(
            data.productionBeforeAttack,
            data.attackForceBps - data.defenseForceBps,
            2 * data.attackForceBps
        );
        if (stolenAmount != 0) {
            (address landOwner, uint256 pendingBefore) =
                productionEngine.recordCombatLoot(landId, attacker, stolenAmount);
            if (landOwner != data.defender || pendingBefore != data.productionBeforeAttack) {
                revert NoPendingProduction();
            }
        }
    }
}
