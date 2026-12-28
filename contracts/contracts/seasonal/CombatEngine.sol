// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./CombatMath.sol";

interface ICombatSeasonCollectionIdentity {
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}
interface ICombatLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function landCountOf(address account) external view returns (uint256);
}
interface ICombatAvatarRegistry { function avatarCountOf(address account) external view returns (uint256); }
interface ICombatLandProgression { function defensePercentageOf(uint256 landId) external view returns (uint256); }
interface ICombatSeasonManager {
    function owner() external view returns (address);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function currentSeasonPhase(uint256 seasonId) external view returns (uint8);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
}
interface ICombatProduction {
    function settleForCombat(uint256 landId) external returns (address landOwner, uint256 pendingAmount);
    function stealPendingProduction(uint256 landId, address expectedOwner, address attacker, uint256 amount) external;
}
interface ICombatSeasonToken { function balanceOf(address account) external view returns (uint256); }
interface ICombatConsumables {
    function seasonId() external view returns (uint256);
    function landNFT() external view returns (address);
    function seasonManager() external view returns (address);
    function combatEngine() external view returns (address);
    function isShieldActive(uint256 landId) external view returns (bool);
    function attackBoostBalanceOf(address account) external view returns (uint256);
    function consumeAttackBoost(address attacker) external;
}

/// @notice Deterministic combat. Attack windows are global; CLY is read from the wallet
///         at the instant of each attack and is never reserved, locked or burned.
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
    address public consumables;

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
    error NoPendingProduction();
    error AttackLimitReached();
    error TargetAlreadyAttackedThisWindow();
    error ModulePaused();
    error InvalidConsumables();
    error ConsumablesAlreadyConfigured();
    error ShieldActive();
    error AttackBoostUnavailable();

    event AttackBoostConsumed(uint256 indexed attackId, address indexed attacker);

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
            landNFT_ == address(0) || avatarNFT_ == address(0) || seasonManager_ == address(0) ||
            productionEngine_ == address(0) || seasonToken_ == address(0) || landProgression_ == address(0)
        ) revert ZeroAddress();

        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ICombatSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress != seasonToken_ || endTime <= startTime) revert InvalidConfiguration();
        if (
            !ICombatSeasonCollectionIdentity(landNFT_).seasonIdentityConfigured() ||
            ICombatSeasonCollectionIdentity(landNFT_).seasonId() != seasonId_ ||
            !ICombatSeasonCollectionIdentity(avatarNFT_).seasonIdentityConfigured() ||
            ICombatSeasonCollectionIdentity(avatarNFT_).seasonId() != seasonId_
        ) revert InvalidConfiguration();

        landNFT = ICombatLand(landNFT_);
        avatarNFT = ICombatAvatarRegistry(avatarNFT_);
        seasonManager = ICombatSeasonManager(seasonManager_);
        productionEngine = ICombatProduction(productionEngine_);
        seasonToken = ICombatSeasonToken(seasonToken_);
        landProgression = ICombatLandProgression(landProgression_);
        seasonId = seasonId_;
    }

    /// @notice Compatibility read: attack power is the wallet balance; no reserve is locked.
    function combatReservesOf(address player)
        external view returns (uint256 activeAttack, uint256 defense, uint64 attackExpiresAt, uint256 freeBalance)
    {
        activeAttack = seasonToken.balanceOf(player);
        defense = 0;
        attackExpiresAt = 0;
        freeBalance = activeAttack;
    }

    /// @notice One attack per avatar each global six-hour round; wallet CLY is divided evenly.
    function attack(uint256 landId) external nonReentrant returns (uint256 attackId) {
        return _attack(landId, false);
    }

    /// @notice Consumes one 0.05 WLD boost for this avatar's attack and adds 25 percentage points.
    function attackWithBoost(uint256 landId) external nonReentrant returns (uint256 attackId) {
        return _attack(landId, true);
    }

    /// @notice Binds the season's consumable ledger once, before the season starts.
    function setConsumables(address consumables_) external {
        if (msg.sender != seasonManager.owner()) revert InvalidConsumables();
        if (consumables != address(0)) revert ConsumablesAlreadyConfigured();
        if (consumables_ == address(0) || consumables_.code.length == 0) revert InvalidConsumables();
        (, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (block.timestamp >= startTime) revert InvalidConsumables();
        ICombatConsumables candidate = ICombatConsumables(consumables_);
        if (candidate.seasonId() != seasonId || candidate.landNFT() != address(landNFT) || candidate.seasonManager() != address(seasonManager) || candidate.combatEngine() != address(this)) revert InvalidConsumables();
        consumables = consumables_;
    }

    function _attack(uint256 landId, bool useBoost) internal returns (uint256 attackId) {
        if (!seasonManager.isModuleOperational(seasonId, 3)) revert ModulePaused();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if (phase != 2 && phase != 3) revert AttacksNotEnabled();

        address defender = landNFT.ownerOf(landId);
        if (defender == msg.sender) revert InvalidTarget();
        if (consumables != address(0) && ICombatConsumables(consumables).isShieldActive(landId)) revert ShieldActive();
        (uint256 attackForce, uint256 defenseForce) = _snapshotForces(msg.sender, defender, landId);
        if (useBoost) {
            if (consumables == address(0) || ICombatConsumables(consumables).attackBoostBalanceOf(msg.sender) == 0) {
                revert AttackBoostUnavailable();
            }
            attackForce += 25 ether;
        }
        _consumeAttempt(msg.sender, landId);
        (uint256 productionAvailable, uint256 stolenAmount) =
            _settleAndResolve(landId, defender, attackForce, defenseForce);
        if (useBoost) ICombatConsumables(consumables).consumeAttackBoost(msg.sender);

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
        if (useBoost) emit AttackBoostConsumed(attackId, msg.sender);
    }

    function _snapshotForces(address attacker, address defender, uint256 landId)
        internal view returns (uint256 attackForce, uint256 defenseForce)
    {
        uint256 avatarCount = avatarNFT.avatarCountOf(attacker);
        if (avatarCount == 0) revert AttackerNeedsAvatar();
        if (landNFT.landCountOf(defender) == 0) revert DefenderNeedsParcel();

        uint256 tokensPerAvatar = seasonToken.balanceOf(attacker) / avatarCount;
        attackForce = CombatMath.attackPercentageForTokens(tokensPerAvatar);
        if (attackForce == 0) revert AttackerNeedsAttackReserve();
        defenseForce = landProgression.defensePercentageOf(landId);
    }

    function _consumeAttempt(address attacker, uint256 landId) internal {
        uint256 window = (block.timestamp + ATTACK_WINDOW_OFFSET) / ATTACK_WINDOW;
        if (lastAttackWindowPlusOne[attacker][landId] == window + 1) revert TargetAlreadyAttackedThisWindow();
        if (attackWindowOf[attacker] != window) {
            attackWindowOf[attacker] = window;
            attacksUsedInWindow[attacker] = 0;
        }
        uint256 avatarCapacity = avatarNFT.avatarCountOf(attacker);
        if (attacksUsedInWindow[attacker] >= avatarCapacity) revert AttackLimitReached();
        attacksUsedInWindow[attacker] += 1;
        lastAttackWindowPlusOne[attacker][landId] = window + 1;
    }

    function _settleAndResolve(uint256 landId, address defender, uint256 attackForce, uint256 defenseForce)
        internal returns (uint256 pendingAmount, uint256 stolenAmount)
    {
        (address settledOwner, uint256 amount) = productionEngine.settleForCombat(landId);
        if (settledOwner != defender || amount == 0) revert NoPendingProduction();
        pendingAmount = amount;
        if (attackForce > defenseForce) {
            stolenAmount = CombatMath.calculateLoot(pendingAmount, attackForce, defenseForce);
            if (stolenAmount != 0) productionEngine.stealPendingProduction(landId, defender, msg.sender, stolenAmount);
        }
    }

    function _recordAttack(Attack memory record) internal returns (uint256 attackId) {
        attackId = nextAttackId++;
        attacks[attackId] = record;
        emit AttackResolved(
            attackId, record.attacker, record.defender, record.landId, record.productionAvailable,
            record.attackForce, record.defenseForce, record.stolenAmount
        );
    }

    function currentAttackWindow(address player) external view returns (uint256) {
        player;
        return (block.timestamp + ATTACK_WINDOW_OFFSET) / ATTACK_WINDOW;
    }
}
