// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./CombatMath.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ICombatSeasonCollectionIdentity {
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

interface ICombatLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function landCountOf(address account) external view returns (uint256);
}

interface ICombatAvatarRegistry {
    function avatarCountOf(address account) external view returns (uint256);
}

interface ICombatLandProgression {
    function defenseCapOf(uint256 landId) external view returns (uint256);
    function defenseTokensForFullProtectionOf(uint256 landId) external view returns (uint256);
    function maximumDefenseReserveOf(address player) external view returns (uint256);
}

interface ICombatSeasonManager {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function currentSeasonPhase(uint256 seasonId) external view returns (uint8);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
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
    function activeAttackReserveOf(address account) external view returns (uint256);
    function attackReserveUntil(address account) external view returns (uint64);
    function defenseReserveOf(address account) external view returns (uint256);
    function activeDefenseReserveOf(address account) external view returns (uint256);
    function freeBalanceOf(address account) external view returns (uint256);
    function reserveAttack(address account, uint256 amount, uint64 expiresAt) external;
    function setDefenseReserve(address account, uint256 amount) external;
    function lockEligible(address account, uint256 amount) external;
    function unlockEligible(address account, uint256 amount) external;
    function moveLockedEligible(address from, address to, uint256 amount) external;
}

/// @notice Deterministic synchronous combat using avatar-normalized attack force and parcel-normalized defense.
contract CombatEngine is ReentrancyGuard {
    uint256 public constant ATTACK_WINDOW = 6 hours;
    uint256 public constant ATTACK_WINDOW_OFFSET = 5 hours;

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
    ICombatLandProgression public immutable landProgression;
    uint256 public immutable seasonId;

    uint256 public nextAttackId = 1;
    mapping(uint256 => Attack) public attacks;
    mapping(address => uint256) public attackWindowOf;
    mapping(address => uint256) public attacksUsedInWindow;
    mapping(address => mapping(uint256 => uint256)) public lastAttackWindowPlusOne;

    error ZeroAddress();
    error InvalidConfiguration();
    error SeasonNotActive();
    error AttacksNotEnabled();
    error InvalidTarget();
    error AttackerNeedsAvatar();
    error AttackerNeedsAttackReserve();
    error DefenderNeedsParcel();
    error DefenseReserveTooLarge();
    error NoPendingProduction();
    error AttackLimitReached();
    error TargetAlreadyAttackedThisWindow();
    error ModulePaused();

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
        address landProgression_,
        uint256 seasonId_
    ) {
        if (
            landNFT_ == address(0) ||
            avatarNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            productionEngine_ == address(0) ||
            seasonToken_ == address(0) ||
            landProgression_ == address(0)
        ) revert ZeroAddress();

        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ICombatSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress != seasonToken_ || endTime <= startTime) revert InvalidConfiguration();
        if (!ICombatSeasonCollectionIdentity(landNFT_).seasonIdentityConfigured() || ICombatSeasonCollectionIdentity(landNFT_).seasonId() != seasonId_ || !ICombatSeasonCollectionIdentity(avatarNFT_).seasonIdentityConfigured() || ICombatSeasonCollectionIdentity(avatarNFT_).seasonId() != seasonId_) revert InvalidConfiguration();

        landNFT = ICombatLand(landNFT_);
        avatarNFT = ICombatAvatarRegistry(avatarNFT_);
        seasonManager = ICombatSeasonManager(seasonManager_);
        productionEngine = ICombatProduction(productionEngine_);
        seasonToken = ICombatSeasonToken(seasonToken_);
        landProgression = ICombatLandProgression(landProgression_);
        seasonId = seasonId_;
    }

    /// @notice Assigns CLY to attack and locks it for exactly six hours.
    /// @dev The reserve is divided equally across every soulbound avatar owned by the player.
    function assignAttack(uint256 amount) external {
        if (!seasonManager.isModuleOperational(seasonId, 3)) revert ModulePaused();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (avatarNFT.avatarCountOf(msg.sender) == 0) revert AttackerNeedsAvatar();
        seasonToken.reserveAttack(msg.sender, amount, uint64(block.timestamp + ATTACK_WINDOW));
    }

    /// @notice Sets the player's general defense reserve; zero releases all defensive CLY.
    /// @dev The reserve is divided equally across every parcel owned by the player; each parcel then converts its share to a level-based defense percentage.
    function setDefenseReserve(uint256 amount) external {
        if (!seasonManager.isModuleOperational(seasonId, 3)) revert ModulePaused();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (landNFT.landCountOf(msg.sender) == 0) revert DefenderNeedsParcel();
        if (amount > landProgression.maximumDefenseReserveOf(msg.sender)) revert DefenseReserveTooLarge();
        seasonToken.setDefenseReserve(msg.sender, amount);
    }

    function combatReservesOf(address player)
        external
        view
        returns (uint256 activeAttack, uint256 defense, uint64 attackExpiresAt, uint256 freeBalance)
    {
        activeAttack = seasonToken.activeAttackReserveOf(player);
        defense = seasonToken.activeDefenseReserveOf(player);
        attackExpiresAt = seasonToken.attackReserveUntil(player);
        freeBalance = seasonToken.freeBalanceOf(player);
    }

    /// @notice Resolves an attack immediately against production currently available on a target parcel.
    /// @dev A player needs a soulbound avatar, but does not need to own any parcels.
    ///      Each owned avatar provides one attack attempt per fixed Argentina-time round.
    function attack(uint256 landId) external nonReentrant returns (uint256 attackId) {
        if (!seasonManager.isModuleOperational(seasonId, 3)) revert ModulePaused();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if (phase != 2 && phase != 3) revert AttacksNotEnabled();

        address defender = landNFT.ownerOf(landId);
        if (defender == msg.sender) revert InvalidTarget();

        (uint256 attackForce, uint256 defenseForce) = _snapshotForces(msg.sender, defender, landId);
        _consumeAttempt(msg.sender, landId);

        (uint256 productionAvailable, uint256 stolenAmount) =
            _settleAndResolve(landId, defender, attackForce, defenseForce);

        Attack memory record = Attack({
            attacker: msg.sender,
            defender: defender,
            landId: landId,
            attackedAt: uint64(block.timestamp),
            productionAvailable: productionAvailable,
            attackForce: attackForce,
            defenseForce: defenseForce,
            stolenAmount: stolenAmount
        });
        attackId = _recordAttack(record);
    }

    function _snapshotForces(address attacker, address defender, uint256 landId)
        internal
        view
        returns (uint256 attackForce, uint256 defenseForce)
    {
        uint256 avatarCount = avatarNFT.avatarCountOf(attacker);
        if (avatarCount == 0) revert AttackerNeedsAvatar();

        uint256 assignedAttack = seasonToken.activeAttackReserveOf(attacker);
        if (assignedAttack == 0) revert AttackerNeedsAttackReserve();

        uint256 defenderParcelCount = landNFT.landCountOf(defender);
        if (defenderParcelCount == 0) revert DefenderNeedsParcel();

        attackForce = CombatMath.forcePerUnit(assignedAttack, avatarCount);
        uint256 defenseShare = CombatMath.forcePerUnit(
            seasonToken.activeDefenseReserveOf(defender),
            defenderParcelCount
        );
        uint256 tokensForFullProtection = landProgression.defenseTokensForFullProtectionOf(landId);
        defenseForce = Math.mulDiv(defenseShare, 100 * 1e18, tokensForFullProtection);
        uint256 parcelDefenseCap = landProgression.defenseCapOf(landId);
        if (defenseForce > parcelDefenseCap) defenseForce = parcelDefenseCap;
    }

    function _consumeAttempt(address attacker, uint256 landId) internal {
        uint256 window = (block.timestamp + ATTACK_WINDOW_OFFSET) / ATTACK_WINDOW;
        if (lastAttackWindowPlusOne[attacker][landId] == window + 1) {
            revert TargetAlreadyAttackedThisWindow();
        }
        if (attackWindowOf[attacker] != window) {
            attackWindowOf[attacker] = window;
            attacksUsedInWindow[attacker] = 0;
        }
        uint256 avatarCapacity = avatarNFT.avatarCountOf(attacker);
        if (attacksUsedInWindow[attacker] >= avatarCapacity) {
            revert AttackLimitReached();
        }

        attacksUsedInWindow[attacker] += 1;
        lastAttackWindowPlusOne[attacker][landId] = window + 1;
    }

    function _settleAndResolve(
        uint256 landId,
        address defender,
        uint256 attackForce,
        uint256 defenseForce
    ) internal returns (uint256 settledAmount, uint256 stolenAmount) {
        // Settlement is authoritative and returns the exact amount minted. Avoid a
        // separate pendingProduction() read; a zero settlement reverts atomically.
        (address settledOwner, uint256 amount) = productionEngine.settleForCombat(landId);
        if (settledOwner != defender || amount == 0) revert NoPendingProduction();
        settledAmount = amount;

        if (attackForce > defenseForce && attackForce != 0) {
            stolenAmount = CombatMath.calculateLoot(settledAmount, attackForce, defenseForce);
        }

        seasonToken.lockEligible(defender, settledAmount);
        if (stolenAmount != 0) {
            seasonToken.moveLockedEligible(defender, msg.sender, stolenAmount);
        }
        uint256 returnedAmount = settledAmount - stolenAmount;
        if (returnedAmount != 0) {
            seasonToken.unlockEligible(defender, returnedAmount);
        }
    }

    function _recordAttack(Attack memory record) internal returns (uint256 attackId) {
        attackId = nextAttackId++;
        attacks[attackId] = record;
        Attack storage stored = attacks[attackId];
        emit AttackResolved(
            attackId,
            stored.attacker,
            stored.defender,
            stored.landId,
            stored.productionAvailable,
            stored.attackForce,
            stored.defenseForce,
            stored.stolenAmount
        );
    }

    function currentAttackWindow(address player) external view returns (uint256) {
        // The six-hour window is global; retain the player argument for ABI compatibility.
        player;
        return (block.timestamp + ATTACK_WINDOW_OFFSET) / ATTACK_WINDOW;
    }
}
