// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface IProductionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function mintedAt(uint256 tokenId) external view returns (uint64);
    function seasonOfLand(uint256 tokenId) external view returns (uint256);
    function totalMintedForSeason(uint256 seasonId) external view returns (uint256);
}

interface IProductionSeasonManager {
    function owner() external view returns (address);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function isClaimActive(uint256 seasonId) external view returns (bool);
    function gameTimestamp() external view returns (uint64);
    function isGamePaused() external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IProductionObjectiveRecorder {
    function recordUpgrade(address player, uint256 landId, uint8 newLevel) external;
}

interface IProductionSeasonToken {
    function mintEligibleForProduction(address account, uint256 amount) external;
    function burnForUpgrade(address account, uint256 amount) external;
}

/// @notice Per-parcel five-level production engine with segmented, lossless accrual.
contract ProductionEngine is ReentrancyGuard {
    uint256 public constant SECONDS_PER_HOUR = 1 hours;
    uint64 public constant MIN_CLAIM_INTERVAL = 1 hours;
    uint256 public constant MAX_LANDS_PER_CLAIM = 50;
    uint8 public constant MAX_LEVEL = 5;
    uint256 public constant UPGRADE_COST_HOURS = 10;
    uint256 public constant SPECIALIZATION_COST_BPS = 12_500;

    enum Specialization {
        None,
        Miner,
        Defensive
    }

    IProductionLand public immutable landNFT;
    IProductionSeasonManager public immutable seasonManager;
    IProductionSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;
    uint256 public immutable tokensPerLandPerHour;
    address public objectiveEngine;
    address public combatEngine;

    // Level defaults to 1 for every parcel. Fractional token-seconds carry across claims/upgrades.
    mapping(uint256 => uint8) private _levelOf;
    mapping(uint256 => Specialization) public specializationOf;
    mapping(uint256 => uint64) public lastClaimedAt;
    mapping(uint256 => uint64) public lastPlayerClaimAt;
    mapping(uint256 => uint256) public fractionalRemainder;
    mapping(uint256 => uint256) public combatLootDeducted;
    mapping(uint256 => bool) public finalizedAtSeasonEnd;
    uint256 public finalizedLandCount;

    error ZeroAddress();
    error InvalidRate();
    error InvalidSeason();
    error EmptyBatch();
    error BatchTooLarge();
    error NotLandOwner();
    error NothingToClaim();
    error ClaimTooSoon();
    error SeasonNotActive();
    error MaximumLevelReached();
    error WrongSeasonLand();
    error SeasonNotEnded();
    error AlreadyFinalized();
    error InvalidSpecialization();
    error SpecializationLocked();
    error OnlyObjectiveEngine();
    error ObjectiveEngineAlreadyConfigured();
    error CombatEngineAlreadyConfigured();
    error OnlyCombatEngine();
    error InvalidCombatLoot();
    error GamePaused();

    event ObjectiveEngineConfigured(address indexed objectiveEngine);
    event CombatEngineConfigured(address indexed combatEngine);
    event ProductionLootTransferred(address indexed attacker, address indexed landOwner, uint256 indexed landId, uint256 amount, uint256 pendingBefore, uint256 pendingAfter);
    event LandSpecializationSelected(address indexed owner, uint256 indexed landId, Specialization specialization);
    event LandUpgraded(
        address indexed owner,
        uint256 indexed landId,
        uint8 previousLevel,
        uint8 newLevel,
        uint256 burnedCost,
        uint256 productionSettled
    );
    event LandProductionFinalized(address indexed landOwner, uint256 indexed landId, uint256 tokensMinted);
    event ProductionClaimed(
        address indexed owner,
        uint256 indexed seasonId,
        uint256[] landIds,
        uint256 hoursProduced,
        uint256 elapsedSeconds,
        uint256 tokensMinted
    );

    constructor(address landNFT_, address seasonManager_, uint256 seasonId_, uint256 rate_) {
        if (landNFT_ == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        if (rate_ != 1 ether) revert InvalidRate();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IProductionSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();

        landNFT = IProductionLand(landNFT_);
        seasonManager = IProductionSeasonManager(seasonManager_);
        seasonToken = IProductionSeasonToken(tokenAddress);
        seasonId = seasonId_;
        tokensPerLandPerHour = rate_;
    }

    function setObjectiveEngine(address engine) external {
        if (msg.sender != seasonManager.owner()) revert NotLandOwner();
        if (objectiveEngine != address(0)) revert ObjectiveEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        (, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (seasonManager.gameTimestamp() >= startTime) revert SeasonNotActive();
        objectiveEngine = engine;
        emit ObjectiveEngineConfigured(engine);
    }

    function setCombatEngine(address engine) external {
        if (msg.sender != seasonManager.owner()) revert NotLandOwner();
        if (combatEngine != address(0)) revert CombatEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        (, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (seasonManager.gameTimestamp() >= startTime) revert SeasonNotActive();
        combatEngine = engine;
        emit CombatEngineConfigured(engine);
    }

    /// @notice Initializes the level-two reward parcel after its NFT has been minted from the reserve.
    function initializeRewardParcel(uint256 landId, Specialization selected) external {
        if (msg.sender != objectiveEngine || objectiveEngine == address(0)) revert OnlyObjectiveEngine();
        if (selected > Specialization.Defensive) revert InvalidSpecialization();
        _requireSeasonLand(landId);
        if (_level(landId) != 1) revert SpecializationLocked();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        _levelOf[landId] = 2;
        specializationOf[landId] = selected;
        emit LandSpecializationSelected(landNFT.ownerOf(landId), landId, selected);
        emit LandUpgraded(landNFT.ownerOf(landId), landId, 1, 2, 0, 0);
    }

    /// @notice Claims accrued production for up to 50 parcels owned by the caller.
    /// @dev Fractional token-seconds are carried forward, so frequent claims cannot destroy value.
    function claimProduction(uint256[] calldata landIds) external nonReentrant {
        if (!seasonManager.isClaimActive(seasonId)) revert SeasonNotActive();
        uint256 length = landIds.length;
        if (length == 0) revert EmptyBatch();
        if (length > MAX_LANDS_PER_CLAIM) revert BatchTooLarge();

        uint256 totalTokens;
        uint256 totalHours;
        uint64 nowGame = seasonManager.gameTimestamp();
        (, uint64 seasonStart,) = seasonManager.seasons(seasonId);
        uint256 totalElapsedSeconds;
        for (uint256 i; i < length; ++i) {
            uint256 landId = landIds[i];
            if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
            uint64 lastPlayerClaim = lastPlayerClaimAt[landId];
            if (lastPlayerClaim == 0) {
                uint64 firstEligibleClaim = landNFT.mintedAt(landId);
                if (firstEligibleClaim < seasonStart) firstEligibleClaim = seasonStart;
                if (nowGame < uint256(firstEligibleClaim) + MIN_CLAIM_INTERVAL) revert ClaimTooSoon();
            } else if (nowGame < uint256(lastPlayerClaim) + MIN_CLAIM_INTERVAL) {
                revert ClaimTooSoon();
            }
            (uint256 hoursProduced, uint256 elapsedSeconds, uint256 amount) = _settleLand(landId);
            lastPlayerClaimAt[landId] = nowGame;
            totalHours += hoursProduced;
            totalElapsedSeconds += elapsedSeconds;
            totalTokens += amount;
        }

        if (totalTokens == 0) revert NothingToClaim();
        seasonToken.mintEligibleForProduction(msg.sender, totalTokens);
        emit ProductionClaimed(msg.sender, seasonId, landIds, totalHours, totalElapsedSeconds, totalTokens);
    }

    /// @notice Upgrades one parcel, settling old-rate production before burning its cost.
    /// @dev Cost is 10 hours of the current level's production; burn and level change are atomic.
    function upgradeLand(uint256 landId) external nonReentrant returns (uint8 newLevel) {
        return _upgradeLand(landId, specializationOf[landId]);
    }

    /// @notice Selects Miner, Defensive or None on the first upgrade from level 1 to 2.
    function chooseSpecializationAndUpgrade(uint256 landId, Specialization selected)
        external
        nonReentrant
        returns (uint8 newLevel)
    {
        if (selected > Specialization.Defensive) revert InvalidSpecialization();
        if (_level(landId) != 1) revert SpecializationLocked();
        return _upgradeLand(landId, selected);
    }

    function _upgradeLand(uint256 landId, Specialization selected) internal returns (uint8 newLevel) {
        if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
        _requireSeasonLand(landId);
        // Upgrades settle old-rate production, so they are closed with claims during Total War.
        if (!seasonManager.isClaimActive(seasonId)) revert SeasonNotActive();

        uint8 currentLevel = _level(landId);
        if (currentLevel >= MAX_LEVEL) revert MaximumLevelReached();
        if (currentLevel > 1 && selected != specializationOf[landId]) revert SpecializationLocked();

        // Settle the old production rate before selecting or applying the new level.
        (,, uint256 settledAmount) = _settleLand(landId);
        if (settledAmount != 0) {
            seasonToken.mintEligibleForProduction(msg.sender, settledAmount);
            // An upgrade settles production to the wallet, so it restarts that parcel's one-hour claim interval.
            lastPlayerClaimAt[landId] = seasonManager.gameTimestamp();
        }

        uint256 baseRate = tokensPerLandPerHour * (uint256(1) << (currentLevel - 1));
        uint256 cost = baseRate * UPGRADE_COST_HOURS;
        if (selected != Specialization.None) cost = Math.mulDiv(cost, SPECIALIZATION_COST_BPS, 10_000);
        seasonToken.burnForUpgrade(msg.sender, cost);

        if (currentLevel == 1) {
            specializationOf[landId] = selected;
            emit LandSpecializationSelected(msg.sender, landId, selected);
        }
        newLevel = currentLevel + 1;
        _levelOf[landId] = newLevel;
        if (objectiveEngine != address(0)) {
            IProductionObjectiveRecorder(objectiveEngine).recordUpgrade(msg.sender, landId, newLevel);
        }
        emit LandUpgraded(msg.sender, landId, currentLevel, newLevel, cost, settledAmount);
    }

    /// @notice Converts only the stolen part of still-pending production into eligible tokens for the attacker.
    /// @dev The un-stolen remainder stays pending and can be attacked by another wallet before it is claimed.
    function recordCombatLoot(uint256 landId, address attacker, uint256 amount)
        external
        nonReentrant
        returns (address landOwner, uint256 pendingBefore)
    {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (attacker == address(0) || amount == 0) revert InvalidCombatLoot();
        landOwner = landNFT.ownerOf(landId);
        _requireSeasonLand(landId);
        (, pendingBefore) = _pendingProduction(landId);
        if (amount > pendingBefore) revert InvalidCombatLoot();
        combatLootDeducted[landId] += amount;
        seasonToken.mintEligibleForProduction(attacker, amount);
        emit ProductionLootTransferred(attacker, landOwner, landId, amount, pendingBefore, pendingBefore - amount);
    }

    /// @notice Permissionless final settlement in batches after the season closes.
    /// @dev Ranking cannot finalize until every minted parcel has been processed.
    function finalizeProduction(uint256[] calldata landIds) external nonReentrant {
        (, , uint64 seasonEnd) = seasonManager.seasons(seasonId);
        // Final settlement is permitted during an emergency pause only after virtual season end.
        if (seasonManager.gameTimestamp() < seasonEnd) revert SeasonNotEnded();
        uint256 length = landIds.length;
        if (length == 0) revert EmptyBatch();
        if (length > MAX_LANDS_PER_CLAIM) revert BatchTooLarge();

        for (uint256 i; i < length; ++i) {
            uint256 landId = landIds[i];
            _requireSeasonLand(landId);
            if (finalizedAtSeasonEnd[landId]) revert AlreadyFinalized();
            address landOwner = landNFT.ownerOf(landId);
            (,, uint256 amount) = _settleLand(landId);
            if (amount != 0) seasonToken.mintEligibleForProduction(landOwner, amount);
            finalizedAtSeasonEnd[landId] = true;
            finalizedLandCount += 1;
            emit LandProductionFinalized(landOwner, landId, amount);
        }
    }

    function allProductionFinalized() external view returns (bool) {
        return finalizedLandCount == landNFT.totalMintedForSeason(seasonId);
    }

    function _requireSeasonLand(uint256 landId) internal view {
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();
    }

    function _level(uint256 landId) internal view returns (uint8) {
        uint8 stored = _levelOf[landId];
        return stored == 0 ? 1 : stored;
    }

    function _settleLand(uint256 landId)
        internal
        returns (uint256 completeHours, uint256 elapsedSeconds, uint256 amount)
    {
        _requireSeasonLand(landId);
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        uint256 from = lastClaimedAt[landId];
        if (from == 0) {
            from = landNFT.mintedAt(landId);
            if (from < seasonStart) from = seasonStart;
        }
        uint256 nowGame = seasonManager.gameTimestamp();
        uint256 cutoff = nowGame < seasonEnd ? nowGame : seasonEnd;
        if (cutoff <= from) return (0, 0, 0);

        elapsedSeconds = cutoff - from;
        completeHours = elapsedSeconds / SECONDS_PER_HOUR;
        uint256 rate = _productionRate(landId);
        uint256 numerator = elapsedSeconds * rate + fractionalRemainder[landId];
        uint256 grossAmount = numerator / SECONDS_PER_HOUR;
        uint256 looted = combatLootDeducted[landId];
        if (looted > grossAmount) revert InvalidCombatLoot();
        amount = grossAmount - looted;
        delete combatLootDeducted[landId];
        fractionalRemainder[landId] = numerator % SECONDS_PER_HOUR;
        lastClaimedAt[landId] = uint64(cutoff);

        // At season close, no time remains to carry the sub-token remainder into.
        if (cutoff == seasonEnd) fractionalRemainder[landId] = 0;
    }

    function pendingProduction(uint256 landId)
        external
        view
        returns (uint256 completeHours, uint256 amount)
    {
        return _pendingProduction(landId);
    }

    function _pendingProduction(uint256 landId)
        internal
        view
        returns (uint256 completeHours, uint256 amount)
    {
        landNFT.ownerOf(landId);
        _requireSeasonLand(landId);
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        uint256 from = lastClaimedAt[landId];
        if (from == 0) {
            from = landNFT.mintedAt(landId);
            if (from < seasonStart) from = seasonStart;
        }
        uint256 nowGame = seasonManager.gameTimestamp();
        uint256 cutoff = nowGame < seasonEnd ? nowGame : seasonEnd;
        if (cutoff > from) {
            uint256 elapsedSeconds = cutoff - from;
            completeHours = elapsedSeconds / SECONDS_PER_HOUR;
            uint256 rate = _productionRate(landId);
            uint256 grossAmount = (elapsedSeconds * rate + fractionalRemainder[landId]) / SECONDS_PER_HOUR;
            uint256 looted = combatLootDeducted[landId];
            if (looted > grossAmount) revert InvalidCombatLoot();
            amount = grossAmount - looted;
        }
    }

    function levelOf(uint256 landId) external view returns (uint8) {
        landNFT.ownerOf(landId);
        _requireSeasonLand(landId);
        return _level(landId);
    }

    function productionRateOf(uint256 landId) external view returns (uint256) {
        landNFT.ownerOf(landId);
        _requireSeasonLand(landId);
        return _productionRate(landId);
    }

    function defenseBonusBpsOf(uint256 landId) external view returns (uint256) {
        landNFT.ownerOf(landId);
        _requireSeasonLand(landId);
        return specializationOf[landId] == Specialization.Defensive ? _specializationBonusBps(_level(landId)) : 0;
    }

    function _productionRate(uint256 landId) internal view returns (uint256) {
        uint256 baseRate = tokensPerLandPerHour * (uint256(1) << (_level(landId) - 1));
        if (specializationOf[landId] == Specialization.Miner) {
            return Math.mulDiv(baseRate, 10_000 + _specializationBonusBps(_level(landId)), 10_000);
        }
        return baseRate;
    }

    function _specializationBonusBps(uint8 level) internal pure returns (uint256) {
        if (level == 1) return 0;
        return uint256(level - 1) * 250;
    }

    function upgradeCostOf(uint256 landId) external view returns (uint256) {
        landNFT.ownerOf(landId);
        _requireSeasonLand(landId);
        uint8 currentLevel = _level(landId);
        if (currentLevel >= MAX_LEVEL) return 0;
        uint256 baseRate = tokensPerLandPerHour * (uint256(1) << (currentLevel - 1));
        uint256 cost = baseRate * UPGRADE_COST_HOURS;
        if (specializationOf[landId] != Specialization.None) {
            cost = Math.mulDiv(cost, SPECIALIZATION_COST_BPS, 10_000);
        }
        return cost;
    }
}
