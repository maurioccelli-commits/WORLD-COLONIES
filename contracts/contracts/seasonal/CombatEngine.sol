// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./CombatMath.sol";

interface ICombatLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function landCountOf(address account) external view returns (uint256);
}

interface ICombatAvatarRegistry {
    function avatarCountOf(address account) external view returns (uint256);
}

interface ICombatSeasonManager {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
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
    function balanceOf(address account) external view returns (uint256);
    function lockEligible(address account, uint256 amount) external;
    function unlockEligible(address account, uint256 amount) external;
    function moveLockedEligible(address from, address to, uint256 amount) external;
}

/// @notice Deterministic synchronous combat using avatar-normalized attack force and parcel-normalized defense.
contract CombatEngine is ReentrancyGuard {
    uint256 public constant ATTACK_WINDOW = 6 hours;
    uint8 public constant MAX_ATTACKS_PER_WINDOW = 5;

    struct Attack {
        address attacker;
        address defender;
        uint256 landId;
        uint64 attackedAt;
        uint256 productionAvailable;
        uint256 attackForce;
        uint256 defenseForce;
        uint256 stolenAmount;
    }

    ICombatLand public immutable landNFT;
    ICombatAvatarRegistry public immutable avatarNFT;
    ICombatSeasonManager public immutable seasonManager;
    ICombatProduction public immutable productionEngine;
    ICombatSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;

    uint256 public nextAttackId = 1;
    mapping(uint256 => Attack) public attacks;
    mapping(address => uint256) public attackWindowOf;
    mapping(address => uint8) public attacksUsedInWindow;
    mapping(address => mapping(uint256 => uint256)) public lastAttackWindowPlusOne;

    error ZeroAddress();
    error InvalidConfiguration();
    error SeasonNotActive();
    error InvalidTarget();
    error AttackerNeedsAvatar();
    error DefenderNeedsParcel();
    error NoPendingProduction();
    error AttackLimitReached();
    error TargetAlreadyAttackedThisWindow();

    event AttackResolved(
        uint256 indexed attackId,
        address indexed attacker,
        address indexed defender,
        uint256 landId,
        uint256 productionAvailable,
        uint256 attackForce,
        uint256 defenseForce,
        uint256 stolenAmount
    );

    constructor(
        address landNFT_,
        address avatarNFT_,
        address seasonManager_,
        address productionEngine_,
        address seasonToken_,
        uint256 seasonId_
    ) {
        if (
            landNFT_ == address(0) ||
            avatarNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            productionEngine_ == address(0) ||
            seasonToken_ == address(0)
        ) revert ZeroAddress();

        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ICombatSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress != seasonToken_ || endTime <= startTime) revert InvalidConfiguration();

        landNFT = ICombatLand(landNFT_);
        avatarNFT = ICombatAvatarRegistry(avatarNFT_);
        seasonManager = ICombatSeasonManager(seasonManager_);
        productionEngine = ICombatProduction(productionEngine_);
        seasonToken = ICombatSeasonToken(seasonToken_);
        seasonId = seasonId_;
    }

    /// @notice Resolves an attack immediately against production currently available on a target parcel.
    /// @dev A player needs a soulbound avatar, but does not need to own any parcels.
    ///      All valid attempts consume one of five attempts in the UTC-aligned six-hour window.
    function attack(uint256 landId) external nonReentrant returns (uint256 attackId) {
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();

        address defender = landNFT.ownerOf(landId);
        if (defender == msg.sender) revert InvalidTarget();

        uint256 avatarCount = avatarNFT.avatarCountOf(msg.sender);
        if (avatarCount == 0) revert AttackerNeedsAvatar();

        uint256 defenderParcelCount = landNFT.landCountOf(defender);
        if (defenderParcelCount == 0) revert DefenderNeedsParcel();

        uint256 window = block.timestamp / ATTACK_WINDOW;
        if (lastAttackWindowPlusOne[msg.sender][landId] == window + 1) {
            revert TargetAlreadyAttackedThisWindow();
        }
        if (attackWindowOf[msg.sender] != window) {
            attackWindowOf[msg.sender] = window;
            attacksUsedInWindow[msg.sender] = 0;
        }
        if (attacksUsedInWindow[msg.sender] >= MAX_ATTACKS_PER_WINDOW) {
            revert AttackLimitReached();
        }

        (, uint256 pendingAmount) = productionEngine.pendingProduction(landId);
        if (pendingAmount == 0) revert NoPendingProduction();

        // Snapshot both balances before settling target production, so the loot cannot strengthen defense.
        uint256 attackForce = CombatMath.forcePerUnit(
            seasonToken.balanceOf(msg.sender),
            avatarCount
        );
        uint256 defenseForce = CombatMath.forcePerUnit(
            seasonToken.balanceOf(defender),
            defenderParcelCount
        );

        // The attempt and target lockout are consumed by this valid attack, even when it wins no loot.
        attacksUsedInWindow[msg.sender] += 1;
        lastAttackWindowPlusOne[msg.sender][landId] = window + 1;

        (address settledOwner, uint256 settledAmount) = productionEngine.settleForCombat(landId);
        if (settledOwner != defender || settledAmount != pendingAmount) revert NoPendingProduction();

        uint256 stolenAmount;
        if (attackForce > defenseForce && attackForce != 0) {
            stolenAmount = CombatMath.calculateLoot(settledAmount, attackForce, defenseForce);
        }

        // Newly settled production is eligible. Locking then moving only the loot preserves the
        // exact eligible ledger; the defender retains every unit not stolen.
        seasonToken.lockEligible(defender, settledAmount);
        if (stolenAmount != 0) {
            seasonToken.moveLockedEligible(defender, msg.sender, stolenAmount);
        }
        uint256 returnedAmount = settledAmount - stolenAmount;
        if (returnedAmount != 0) {
            seasonToken.unlockEligible(defender, returnedAmount);
        }

        attackId = nextAttackId++;
        attacks[attackId] = Attack({
            attacker: msg.sender,
            defender: defender,
            landId: landId,
            attackedAt: uint64(block.timestamp),
            productionAvailable: settledAmount,
            attackForce: attackForce,
            defenseForce: defenseForce,
            stolenAmount: stolenAmount
        });

        emit AttackResolved(
            attackId,
            msg.sender,
            defender,
            landId,
            settledAmount,
            attackForce,
            defenseForce,
            stolenAmount
        );
    }

    function currentAttackWindow(address player) external view returns (uint256) {
        return block.timestamp / ATTACK_WINDOW;
    }
}
