// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IForceLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function seasonOfLand(uint256 tokenId) external view returns (uint256);
}

interface IForceSeasonManager {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function isCombatActive(uint256 seasonId) external view returns (bool);
    function gameTimestamp() external view returns (uint64);
    function isGamePaused() external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IForceSeasonToken {
    function lockBalance(address account, uint256 amount) external returns (uint256 nonEligibleLocked, uint256 eligibleLocked);
    function unlockBalance(address account, uint256 nonEligibleAmount, uint256 eligibleAmount) external;
}

/// @notice Reserves season tokens for manual attack and per-parcel defense allocation.
/// @dev Allocated tokens retain their original ranking status and are locked against transfers and upgrades.
contract ForceAllocationEngine is Ownable, ReentrancyGuard {
    IForceLand public immutable landNFT;
    IForceSeasonManager public immutable seasonManager;
    IForceSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;

    address public combatEngine;
    mapping(address => uint256) public attackAllocated;
    mapping(address => uint256) public attackCommitted;
    mapping(address => uint256) public attackNonEligibleLocked;
    mapping(address => uint256) public attackEligibleLocked;
    mapping(address => uint64) public attackWindowStartedAt;
    mapping(address => uint64) public attackWindowEndsAt;
    mapping(uint256 => uint256) public defenseAllocated;
    mapping(uint256 => uint256) public defenseNonEligibleLocked;
    mapping(uint256 => uint256) public defenseEligibleLocked;
    mapping(uint256 => uint64) public defenseLockUntil;
    mapping(uint256 => bool) public landHasPendingAttack;
    mapping(uint256 => uint256) public pendingDefenseSnapshot;
    mapping(uint256 => address) public pendingAttackerOf;
    mapping(uint256 => uint256) public pendingAttackTokens;

    error ZeroAddress();
    error InvalidSeason();
    error SeasonNotActive();
    error CombatNotActive();
    error OnlyCombatEngine();
    error OnlyLandOwner();
    error WrongSeasonLand();
    error InvalidAmount();
    error InsufficientAttackReserve();
    error PendingAttack();
    error NoPendingAttack();
    error InvalidAttackCommitment();
    error CombatEngineAlreadyConfigured();
    error AttackWindowActive();
    error DefenseWindowActive();
    error GamePaused();

    event AttackAllocationChanged(address indexed player, uint256 newAllocation);
    event DefenseAllocationChanged(address indexed player, uint256 indexed landId, uint256 newAllocation);
    event CombatEngineConfigured(address indexed combatEngine);
    event AttackForceCommitted(address indexed attacker, uint256 indexed landId, uint256 attackTokens, uint256 defenseSnapshot);
    event AttackForceReleased(address indexed attacker, uint256 indexed landId, uint256 attackTokens);

    constructor(
        address initialOwner,
        address landNFT_,
        address seasonManager_,
        uint256 seasonId_
    ) Ownable(initialOwner) {
        if (initialOwner == address(0) || landNFT_ == address(0) || seasonManager_ == address(0)) {
            revert ZeroAddress();
        }
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IForceSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();

        landNFT = IForceLand(landNFT_);
        seasonManager = IForceSeasonManager(seasonManager_);
        seasonToken = IForceSeasonToken(tokenAddress);
        seasonId = seasonId_;
    }

    function setCombatEngine(address combatEngine_) external onlyOwner {
        if (combatEngine != address(0)) revert CombatEngineAlreadyConfigured();
        if (combatEngine_ == address(0)) revert ZeroAddress();
        (, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (seasonManager.gameTimestamp() >= startTime) revert SeasonNotActive();
        combatEngine = combatEngine_;
        emit CombatEngineConfigured(combatEngine_);
    }

    function assignAttack(uint256 amount) external nonReentrant {
        _requireSeasonActive();
        _syncAttackWindow(msg.sender);
        if (amount == 0) revert InvalidAmount();
        (uint256 nonEligibleLocked, uint256 eligibleLocked) = seasonToken.lockBalance(msg.sender, amount);
        attackNonEligibleLocked[msg.sender] += nonEligibleLocked;
        attackEligibleLocked[msg.sender] += eligibleLocked;
        attackAllocated[msg.sender] += amount;
        emit AttackAllocationChanged(msg.sender, attackAllocated[msg.sender]);
    }

    function withdrawAttack(uint256 amount) external nonReentrant {
        if (seasonManager.isGamePaused()) revert GamePaused();
        _syncAttackWindow(msg.sender);
        if (attackAllocated[msg.sender] == 0) return;
        if (attackWindowEndsAt[msg.sender] != 0 && seasonManager.gameTimestamp() < attackWindowEndsAt[msg.sender]) {
            revert AttackWindowActive();
        }
        if (amount == 0 || amount > attackAllocated[msg.sender]) revert InsufficientAttackReserve();
        attackAllocated[msg.sender] -= amount;
        uint256 nonEligibleRelease = amount < attackNonEligibleLocked[msg.sender]
            ? amount
            : attackNonEligibleLocked[msg.sender];
        uint256 eligibleRelease = amount - nonEligibleRelease;
        attackNonEligibleLocked[msg.sender] -= nonEligibleRelease;
        attackEligibleLocked[msg.sender] -= eligibleRelease;
        seasonToken.unlockBalance(msg.sender, nonEligibleRelease, eligibleRelease);
        emit AttackAllocationChanged(msg.sender, attackAllocated[msg.sender]);
    }

    /// @notice Permissionlessly releases the attack reserve after its six-hour window.
    function releaseExpiredAttack(address player) external nonReentrant {
        _syncAttackWindow(player);
    }

    function assignDefense(uint256 landId, uint256 amount) external nonReentrant {
        _requireSeasonActive();
        if (landNFT.ownerOf(landId) != msg.sender) revert OnlyLandOwner();
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();
        if (landHasPendingAttack[landId]) revert PendingAttack();
        _syncDefense(landId);
        if (amount == 0) revert InvalidAmount();
        (uint256 nonEligibleLocked, uint256 eligibleLocked) = seasonToken.lockBalance(msg.sender, amount);
        defenseNonEligibleLocked[landId] += nonEligibleLocked;
        defenseEligibleLocked[landId] += eligibleLocked;
        if (defenseLockUntil[landId] == 0) defenseLockUntil[landId] = uint64(seasonManager.gameTimestamp() + 6 hours);
        defenseAllocated[landId] += amount;
        emit DefenseAllocationChanged(msg.sender, landId, defenseAllocated[landId]);
    }

    function withdrawDefense(uint256 landId, uint256 amount) external nonReentrant {
        if (seasonManager.isGamePaused()) revert GamePaused();
        if (landNFT.ownerOf(landId) != msg.sender) revert OnlyLandOwner();
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();
        if (landHasPendingAttack[landId]) revert PendingAttack();
        _syncDefense(landId);
        if (defenseAllocated[landId] == 0) return;
        if (defenseLockUntil[landId] != 0 && seasonManager.gameTimestamp() < defenseLockUntil[landId]) {
            revert DefenseWindowActive();
        }
        if (amount == 0 || amount > defenseAllocated[landId]) revert InvalidAmount();
        defenseAllocated[landId] -= amount;
        uint256 nonEligibleRelease = amount < defenseNonEligibleLocked[landId]
            ? amount
            : defenseNonEligibleLocked[landId];
        uint256 eligibleRelease = amount - nonEligibleRelease;
        defenseNonEligibleLocked[landId] -= nonEligibleRelease;
        defenseEligibleLocked[landId] -= eligibleRelease;
        seasonToken.unlockBalance(msg.sender, nonEligibleRelease, eligibleRelease);
        if (defenseAllocated[landId] == 0) delete defenseLockUntil[landId];
        emit DefenseAllocationChanged(msg.sender, landId, defenseAllocated[landId]);
    }

    /// @notice Releases a parcel's defensive reserve after six hours.
    function releaseExpiredDefense(uint256 landId) external nonReentrant {
        _syncDefense(landId);
    }

    /// @notice Commits an attack reserve amount and freezes the target parcel's current defense allocation.
    /// @dev Called atomically by CombatEngine; the attack resolves in the same transaction.
    function beginAttack(address attacker, uint256 landId, uint256 attackTokens)
        external
        returns (address defender, uint256 defenseSnapshot)
    {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (!seasonManager.isCombatActive(seasonId)) revert CombatNotActive();
        if (attackTokens == 0) revert InvalidAmount();
        _syncAttackWindow(attacker);
        if (attackWindowStartedAt[attacker] == 0) {
            attackWindowStartedAt[attacker] = seasonManager.gameTimestamp();
            attackWindowEndsAt[attacker] = uint64(seasonManager.gameTimestamp() + 6 hours);
        }
        if (seasonManager.gameTimestamp() >= attackWindowEndsAt[attacker]) revert AttackWindowActive();
        _syncDefense(landId);

        defender = landNFT.ownerOf(landId);
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();
        if (defender == attacker) revert OnlyLandOwner();
        if (landHasPendingAttack[landId]) revert PendingAttack();
        uint256 available = attackAllocated[attacker] - attackCommitted[attacker];
        if (attackTokens > available) revert InsufficientAttackReserve();

        attackCommitted[attacker] += attackTokens;
        landHasPendingAttack[landId] = true;
        defenseSnapshot = defenseAllocated[landId];
        pendingDefenseSnapshot[landId] = defenseSnapshot;
        pendingAttackerOf[landId] = attacker;
        pendingAttackTokens[landId] = attackTokens;
        emit AttackForceCommitted(attacker, landId, attackTokens, defenseSnapshot);
    }

    /// @notice Releases the committed attack amount and unfreezes the target defense allocation.
    /// @dev The assigned tokens remain locked for the entire window and may back successive avatar attacks.
    function finishAttack(address attacker, uint256 landId, uint256 attackTokens) external {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (!landHasPendingAttack[landId]) revert NoPendingAttack();
        if (pendingAttackerOf[landId] != attacker || pendingAttackTokens[landId] != attackTokens) {
            revert InvalidAttackCommitment();
        }

        // Release the per-attack commitment, but keep the wallet's full reserve locked
        // until the six-hour window expires. The same reserve may back successive avatars.
        attackCommitted[attacker] -= attackTokens;
        landHasPendingAttack[landId] = false;
        delete pendingDefenseSnapshot[landId];
        delete pendingAttackerOf[landId];
        delete pendingAttackTokens[landId];
        emit AttackForceReleased(attacker, landId, attackTokens);
    }

    function availableAttack(address player) external view returns (uint256) {
        if (attackWindowEndsAt[player] != 0 && seasonManager.gameTimestamp() >= attackWindowEndsAt[player]) return 0;
        return attackAllocated[player] - attackCommitted[player];
    }

    function _syncAttackWindow(address player) internal {
        uint64 endsAt = attackWindowEndsAt[player];
        if (endsAt == 0 || seasonManager.gameTimestamp() < endsAt) return;
        uint256 amount = attackAllocated[player];
        if (amount != 0) {
            attackAllocated[player] = 0;
            attackCommitted[player] = 0;
            uint256 nonEligibleRelease = attackNonEligibleLocked[player];
            uint256 eligibleRelease = attackEligibleLocked[player];
            delete attackNonEligibleLocked[player];
            delete attackEligibleLocked[player];
            seasonToken.unlockBalance(player, nonEligibleRelease, eligibleRelease);
            emit AttackAllocationChanged(player, 0);
        }
        delete attackWindowStartedAt[player];
        delete attackWindowEndsAt[player];
    }

    function _syncDefense(uint256 landId) internal {
        uint64 endsAt = defenseLockUntil[landId];
        if (endsAt == 0 || seasonManager.gameTimestamp() < endsAt) return;
        uint256 amount = defenseAllocated[landId];
        if (amount != 0) {
            address player = landNFT.ownerOf(landId);
            defenseAllocated[landId] = 0;
            uint256 nonEligibleRelease = defenseNonEligibleLocked[landId];
            uint256 eligibleRelease = defenseEligibleLocked[landId];
            delete defenseNonEligibleLocked[landId];
            delete defenseEligibleLocked[landId];
            seasonToken.unlockBalance(player, nonEligibleRelease, eligibleRelease);
            emit DefenseAllocationChanged(player, landId, 0);
        }
        delete defenseLockUntil[landId];
    }

    function _requireSeasonActive() internal view {
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
    }
}
