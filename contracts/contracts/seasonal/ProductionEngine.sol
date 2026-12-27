// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
interface IProductionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function exists(uint256 landId) external view returns (bool);
    function mintedAt(uint256 tokenId) external view returns (uint64);
    function existingLandIdsLength() external view returns (uint256);
    function existingLandIdAt(uint256 index) external view returns (uint16);
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

interface IProductionSeasonManager {
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
    function currentSeasonPhase(uint256 seasonId) external view returns (uint8);
    function eventEngineForSeason(uint256 seasonId) external view returns (address);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
}

interface IProductionEventEngine {
    function weightedProductionSeconds(uint256 seasonId, uint64 from, uint64 to)
        external view returns (uint256);
}

interface IProductionSeasonToken {
    function mintEligibleForProduction(address account, uint256 amount) external;
    function combatControllers(address account) external view returns (bool);
    function rankingEngine() external view returns (address);
    function markProductionFinalized() external;
}

/// @notice Accrues fixed hourly production per soulbound parcel and settles all remaining production at season close.
contract ProductionEngine is ReentrancyGuard {
    uint256 public constant SECONDS_PER_HOUR = 1 hours;
    uint256 public constant MAX_LANDS_PER_CLAIM = 50;
    uint256 public constant MAX_LAND_IDS_PER_FINALIZATION = 100;
    uint256 public constant PRODUCTION_DENOMINATOR = SECONDS_PER_HOUR * 10_000;
    uint256 public constant MAX_PRODUCTION_MULTIPLIER_BPS = 100_000;

    IProductionLand public immutable landNFT;
    IProductionSeasonManager public immutable seasonManager;
    IProductionSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;
    uint256 public immutable tokensPerLandPerHour;
    uint64 public immutable seasonStartTime;
    uint64 public immutable seasonEndTime;
    mapping(uint256 => uint64) public lastClaimedAt;
    mapping(uint256 => uint256) public productionRemainderNumerator;

    // Cursor and immutable snapshot are array indexes, not token IDs.
    uint256 public finalizationCursor = 1;
    uint256 public finalizationMaxIndex;
    bool public finalizationSnapshotTaken;
    bool public productionFinalized;

    error ZeroAddress();
    error InvalidRate();
    error InvalidSeason();
    error EmptyBatch();
    error BatchTooLarge();
    error NotLandOwner();
    error NothingToClaim();
    error ClaimsPausedDuringTotalWar();
    error ClaimsClosedAfterSeason();
    error CombatSettlementUnavailable();
    error SeasonNotEnded();
    error ProductionAlreadyFinalized();
    error InvalidFinalizationBatch();
    error ModulePaused();

    event ProductionSettledForCombat(address indexed landOwner, uint256 indexed landId, uint256 tokensMinted);
    event SeasonProductionFinalizationProgress(
        uint256 nextArrayIndex,
        uint256 finalizationMaxIndex,
        uint256 accountsCredited,
        uint256 tokensMinted,
        bool completed
    );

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
        if (landNFT_.code.length == 0 || seasonManager_.code.length == 0) revert InvalidSeason();
        if (rate_ == 0) revert InvalidRate();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IProductionSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || tokenAddress.code.length == 0 || endTime <= startTime) revert InvalidSeason();
        if (!IProductionLand(landNFT_).seasonIdentityConfigured() || IProductionLand(landNFT_).seasonId() != seasonId_) revert InvalidSeason();
        uint256 maximumWeightedSeconds = uint256(endTime - startTime) * MAX_PRODUCTION_MULTIPLIER_BPS;
        if (rate_ > (type(uint256).max - (PRODUCTION_DENOMINATOR - 1)) / maximumWeightedSeconds) {
            revert InvalidRate();
        }

        landNFT = IProductionLand(landNFT_);
        seasonManager = IProductionSeasonManager(seasonManager_);
        seasonToken = IProductionSeasonToken(tokenAddress);
        seasonId = seasonId_;
        tokensPerLandPerHour = rate_;
        seasonStartTime = startTime;
        seasonEndTime = endTime;
    }

    /// @notice Claims complete production hours for up to 50 parcels owned by the caller.
    /// @dev Claims are available only in phases 1 and 2. Phase 3 and the season close are locked.
    function claimProduction(uint256[] calldata landIds) external nonReentrant {
        if (!seasonManager.isModuleOperational(seasonId, 2)) revert ModulePaused();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if (phase == 3) revert ClaimsPausedDuringTotalWar();
        if (phase == 4) revert ClaimsClosedAfterSeason();
        if (productionFinalized) revert ProductionAlreadyFinalized();

        uint256 length = landIds.length;
        if (length == 0) revert EmptyBatch();
        if (length > MAX_LANDS_PER_CLAIM) revert BatchTooLarge();

        uint256 totalTokens;
        uint256 totalHours;
        uint256 totalElapsedSeconds;
        for (uint256 i; i < length; ++i) {
            uint256 landId = landIds[i];
            if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
            (uint256 hoursProduced, uint256 elapsedSeconds, uint256 amount) = _settleLand(landId);
            totalHours += hoursProduced;
            totalElapsedSeconds += elapsedSeconds;
            totalTokens += amount;
        }

        if (totalTokens == 0) revert NothingToClaim();
        seasonToken.mintEligibleForProduction(msg.sender, totalTokens);
        emit ProductionClaimed(msg.sender, seasonId, landIds, totalHours, totalElapsedSeconds, totalTokens);
    }

    /// @notice Public settlement used by CombatEngine before resolving an attack.
    /// @dev Newly minted eligible tokens always go to the permanent parcel owner.
    function settleForCombat(uint256 landId) external nonReentrant returns (address landOwner, uint256 amount) {
        if (!seasonManager.isModuleOperational(seasonId, 2) || !seasonManager.isModuleOperational(seasonId, 3)) revert ModulePaused();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if ((phase != 2 && phase != 3) || !seasonToken.combatControllers(msg.sender)) {
            revert CombatSettlementUnavailable();
        }
        landOwner = landNFT.ownerOf(landId);
        (,, amount) = _settleLand(landId);
        if (amount != 0) {
            seasonToken.mintEligibleForProduction(landOwner, amount);
            emit ProductionSettledForCombat(landOwner, landId, amount);
        }
    }

    /// @notice Settles every parcel's remaining production after season end, in bounded permissionless batches.
    /// @dev The first close call snapshots the compact season array; later mints cannot extend this finalization.
    function finalizeSeason(uint256 maxLandIds) external nonReentrant {
        if (!seasonManager.isModuleOperational(seasonId, 2)) revert ModulePaused();
        if (block.timestamp < _seasonEnd()) revert SeasonNotEnded();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        if (maxLandIds == 0 || maxLandIds > MAX_LAND_IDS_PER_FINALIZATION) {
            revert InvalidFinalizationBatch();
        }

        if (!finalizationSnapshotTaken) {
            finalizationMaxIndex = landNFT.existingLandIdsLength();
            finalizationSnapshotTaken = true;
        }
        uint256 snapshotMax = finalizationMaxIndex;
        uint256 cursor = finalizationCursor;
        uint256 processed;
        address[] memory accounts = new address[](maxLandIds);
        uint256[] memory amounts = new uint256[](maxLandIds);
        uint256 accountCount;
        uint256 totalMinted;
        uint64 seasonStart = seasonStartTime;
        uint64 seasonEnd = seasonEndTime;
        uint64 cachedFrom = type(uint64).max;
        uint256 cachedWeightedSeconds;

        while (cursor <= snapshotMax && processed < maxLandIds) {
            uint256 landId = uint256(landNFT.existingLandIdAt(cursor - 1));
            ++cursor;
            ++processed;
            (address landOwner, uint256 amount, uint64 from, uint256 weightedSeconds) =
                _settleLandForFinalization(landId, seasonStart, seasonEnd, cachedFrom, cachedWeightedSeconds);
            if (from < seasonEnd && from != cachedFrom) {
                cachedFrom = from;
                cachedWeightedSeconds = weightedSeconds;
            }
            if (amount == 0) continue;

            uint256 accountIndex;
            while (accountIndex < accountCount && accounts[accountIndex] != landOwner) {
                ++accountIndex;
            }
            if (accountIndex == accountCount) {
                accounts[accountCount] = landOwner;
                ++accountCount;
            }
            amounts[accountIndex] += amount;
            totalMinted += amount;
        }

        finalizationCursor = cursor;
        for (uint256 i; i < accountCount; ++i) {
            seasonToken.mintEligibleForProduction(accounts[i], amounts[i]);
        }

        bool completed = cursor > snapshotMax;
        if (completed) {
            // Production closure is independent from ranking. A paused or failing ranking
            // must never roll back the final production credits or keep production unfinished.
            productionFinalized = true;
            seasonToken.markProductionFinalized();
        }

        emit SeasonProductionFinalizationProgress(
            cursor, snapshotMax, accountCount, totalMinted, completed
        );
    }

    function _settleLand(uint256 landId)
        internal
        returns (uint256 completeHours, uint256 elapsedSeconds, uint256 amount)
    {
        uint64 seasonStart = seasonStartTime;
        uint64 seasonEnd = seasonEndTime;
        uint256 from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        uint256 cutoff = block.timestamp < seasonEnd ? block.timestamp : seasonEnd;
        if (cutoff <= from) return (0, 0, 0);

        uint256 availableSeconds = cutoff - from;
        completeHours = availableSeconds / SECONDS_PER_HOUR;
        uint256 settleTo;
        if (cutoff == seasonEnd) {
            // Finalization includes the final partial hour at the exact season end.
            settleTo = cutoff;
        } else {
            // During phases 1 and 2, only complete elapsed hours are claimable.
            if (completeHours == 0) return (0, 0, 0);
            settleTo = from + completeHours * SECONDS_PER_HOUR;
        }
        elapsedSeconds = settleTo - from;
        uint256 weightedSeconds = _weightedProductionSeconds(uint64(from), uint64(settleTo));
        uint256 numerator = tokensPerLandPerHour * weightedSeconds + productionRemainderNumerator[landId];
        amount = numerator / PRODUCTION_DENOMINATOR;
        productionRemainderNumerator[landId] = numerator % PRODUCTION_DENOMINATOR;
        lastClaimedAt[landId] = uint64(settleTo);
    }

    function _settleLandForFinalization(
        uint256 landId,
        uint64 seasonStart,
        uint64 seasonEnd,
        uint64 cachedFrom,
        uint256 cachedWeightedSeconds
    ) internal returns (address landOwner, uint256 amount, uint64 from, uint256 weightedSeconds) {
        landOwner = landNFT.ownerOf(landId);
        from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        if (from >= seasonEnd) return (landOwner, 0, from, 0);

        weightedSeconds = from == cachedFrom
            ? cachedWeightedSeconds
            : _weightedProductionSeconds(from, seasonEnd);
        uint256 numerator = tokensPerLandPerHour * weightedSeconds + productionRemainderNumerator[landId];
        amount = numerator / PRODUCTION_DENOMINATOR;
        productionRemainderNumerator[landId] = numerator % PRODUCTION_DENOMINATOR;
        lastClaimedAt[landId] = seasonEnd;
    }

    function pendingProduction(uint256 landId)
        external
        view
        returns (uint256 completeHours, uint256 amount)
    {
        landNFT.ownerOf(landId);
        uint64 seasonStart = seasonStartTime;
        uint64 seasonEnd = seasonEndTime;
        uint256 from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        uint256 cutoff = block.timestamp < seasonEnd ? block.timestamp : seasonEnd;
        if (cutoff > from) {
            uint256 availableSeconds = cutoff - from;
            completeHours = availableSeconds / SECONDS_PER_HOUR;
            uint256 settleTo = cutoff == seasonEnd ? cutoff : from + completeHours * SECONDS_PER_HOUR;
            if (settleTo > from) {
                uint256 weightedSeconds = _weightedProductionSeconds(uint64(from), uint64(settleTo));
                uint256 numerator = tokensPerLandPerHour * weightedSeconds + productionRemainderNumerator[landId];
                amount = numerator / PRODUCTION_DENOMINATOR;
            }
        }
    }

    function _weightedProductionSeconds(uint64 from, uint64 to) internal view returns (uint256) {
        address eventEngineAddress = seasonManager.eventEngineForSeason(seasonId);
        if (eventEngineAddress == address(0)) return uint256(to - from) * 10_000;
        uint256 weighted = IProductionEventEngine(eventEngineAddress).weightedProductionSeconds(seasonId, from, to);
        uint256 maximumWeighted = uint256(to - from) * MAX_PRODUCTION_MULTIPLIER_BPS;
        if (weighted > maximumWeighted) revert InvalidRate();
        return weighted;
    }

    function _seasonEnd() internal view returns (uint64 endTime) {
        return seasonEndTime;
    }
}
