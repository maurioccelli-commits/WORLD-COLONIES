// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ICombatLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function seasonOfLand(uint256 tokenId) external view returns (uint256);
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
    function levelOf(uint256 landId) external view returns (uint8);
}

interface ICombatSeasonToken {
    function moveEligible(address from, address to, uint256 amount) external;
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

/// @notice Immediate, deterministic combat. Each valid attack consumes one purchased avatar.
contract CombatEngine is ReentrancyGuard {
    uint256 public constant ATTACK_WINDOW = 6 hours;
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_ATTACK_TOKENS = 500 ether;

    ICombatLand public immutable landNFT;
    ICombatSeasonManager public immutable seasonManager;
    ICombatProduction public immutable productionEngine;
    ICombatSeasonToken public immutable seasonToken;
    ICombatForceAllocation public immutable forceAllocation;
    IAvatarShop public immutable avatarShop;
    uint256 public immutable seasonId;

    mapping(address => mapping(uint256 => uint64)) public lastTargetWindow;

    error ZeroAddress();
    error InvalidConfiguration();
    error SeasonNotActive();
    error InvalidTarget();
    error WrongSeasonLand();
    error NoPendingProduction();
    error AttackWindowTargetAlreadyUsed();
    error InvalidAttackForce();
    error ForceDoesNotWin();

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
        uint256 seasonId_
    ) {
        if (
            landNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            productionEngine_ == address(0) ||
            seasonToken_ == address(0) ||
            forceAllocation_ == address(0) ||
            avatarShop_ == address(0)
        ) revert ZeroAddress();

        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ICombatSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress != seasonToken_ || endTime <= startTime) revert InvalidConfiguration();

        landNFT = ICombatLand(landNFT_);
        seasonManager = ICombatSeasonManager(seasonManager_);
        productionEngine = ICombatProduction(productionEngine_);
        seasonToken = ICombatSeasonToken(seasonToken_);
        forceAllocation = ICombatForceAllocation(forceAllocation_);
        avatarShop = IAvatarShop(avatarShop_);
        seasonId = seasonId_;
    }

    /// @notice Resolves one attack in this transaction; no randomness provider or callback is used.
    /// @dev Attack strength is the allocated reserve divided by five, preserving 500 tokens = 100% base force.
    function attack(uint256 landId, uint256 attackTokens) external nonReentrant returns (uint256 stolenAmount) {
        if (!seasonManager.isCombatActive(seasonId)) revert SeasonNotActive();
        if (attackTokens == 0 || attackTokens > MAX_ATTACK_TOKENS) revert InvalidAttackForce();
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();

        address defender = landNFT.ownerOf(landId);
        if (defender == msg.sender) revert InvalidTarget();

        uint64 windowStart = avatarShop.consumeAvatar(msg.sender);
        if (lastTargetWindow[msg.sender][landId] == windowStart) revert AttackWindowTargetAlreadyUsed();

        (, uint256 productionBeforeAttack) = productionEngine.pendingProduction(landId);
        if (productionBeforeAttack == 0) revert NoPendingProduction();

        (address allocatedDefender, uint256 defenseTokens) =
            forceAllocation.beginAttack(msg.sender, landId, attackTokens);
        if (allocatedDefender != defender) revert InvalidTarget();

        uint256 attackForceBps = Math.mulDiv(attackTokens, BPS, MAX_ATTACK_TOKENS);
        uint8 level = productionEngine.levelOf(landId);
        uint256 defenseCostForFullForce = 10 ether * (uint256(1) << (level - 1));
        uint256 defenseForceBps = Math.mulDiv(defenseTokens, BPS, defenseCostForFullForce);
        if (defenseForceBps > BPS) defenseForceBps = BPS;

        // Settle the parcel's pending production to its owner before transferring any valid loot.
        (address settledOwner, uint256 settledAmount) = productionEngine.settleForCombat(landId);
        if (settledOwner != defender || settledAmount != productionBeforeAttack) revert NoPendingProduction();

        bool success = attackForceBps > defenseForceBps;
        if (success) {
            // R = P * 0.50 * (FA - FD) / FA. No tokens are created by the transfer.
            stolenAmount = Math.mulDiv(
                productionBeforeAttack,
                attackForceBps - defenseForceBps,
                2 * attackForceBps
            );
            if (stolenAmount != 0) seasonToken.moveEligible(defender, msg.sender, stolenAmount);
        }

        lastTargetWindow[msg.sender][landId] = windowStart;
        forceAllocation.finishAttack(msg.sender, landId, attackTokens);

        emit AttackResolved(
            msg.sender,
            defender,
            landId,
            windowStart,
            productionBeforeAttack,
            attackForceBps,
            defenseForceBps,
            success,
            stolenAmount
        );
    }
}
