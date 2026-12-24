// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface IProductionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function exists(uint256 landId) external view returns (bool);
    function mintedAt(uint256 tokenId) external view returns (uint64);
    function highestMintedLandId() external view returns (uint256);
}

interface IProductionSeasonManager {
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
    function currentSeasonPhase(uint256 seasonId) external view returns (uint8);
}

interface IProductionSeasonToken {
    function mintEligibleForProduction(address account, uint256 amount) external;
    function combatControllers(address account) external view returns (bool);
    function rankingEngine() external view returns (address);
    function markProductionFinalized() external;
}

interface IProductionRankingFinalizer {
    function finalize() external;
}

/// @notice Accrues fixed hourly production per soulbound parcel and settles all remaining production at season close.
contract ProductionEngine is ReentrancyGuard {
    uint256 public constant SECONDS_PER_HOUR = 1 hours;
    uint256 public constant MAX_LANDS_PER_CLAIM = 50;
    uint256 public constant MAX_LAND_IDS_PER_FINALIZATION = 100;

    IProductionLand public immutable landNFT;
    IProductionSeasonManager public immutable seasonManager;
    IProductionSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;
    uint256 public immutable tokensPerLandPerHour;

    mapping(uint256 => uint64) public lastClaimedAt;

    // The cursor walks the actual minted ID range, including gaps, in bounded calls.
    uint256 public finalizationCursor = 1;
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
    error RankingEngineNotConfigured();

    event ProductionSettledForCombat(address indexed landOwner, uint256 indexed landId, uint256 tokensMinted);
    event SeasonProductionFinalizationProgress(
        uint256 nextLandId,
        uint256 highestLandId,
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
        if (rate_ == 0) revert InvalidRate();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IProductionSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();

        landNFT = IProductionLand(landNFT_);
        seasonManager = IProductionSeasonManager(seasonManager_);
        seasonToken = IProductionSeasonToken(tokenAddress);
        seasonId = seasonId_;
        tokensPerLandPerHour = rate_;
    }

    /// @notice Claims complete production hours for up to 50 parcels owned by the caller.
    /// @dev Claims are available only in phases 1 and 2. Phase 3 and the season close are locked.
    function claimProduction(uint256[] calldata landIds) external nonReentrant {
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
    /// @dev Once the cursor passes the highest minted ID, production minting is closed and ranking finalization starts.
    function finalizeSeason(uint256 maxLandIds) external nonReentrant {
        if (block.timestamp < _seasonEnd()) revert SeasonNotEnded();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        if (maxLandIds == 0 || maxLandIds > MAX_LAND_IDS_PER_FINALIZATION) {
            revert InvalidFinalizationBatch();
        }

        uint256 highest = landNFT.highestMintedLandId();
        uint256 cursor = finalizationCursor;
        uint256 processed;
        address[] memory accounts = new address[](maxLandIds);
        uint256[] memory amounts = new uint256[](maxLandIds);
        uint256 accountCount;
        uint256 totalMinted;

        while (cursor <= highest && processed < maxLandIds) {
            uint256 landId = cursor;
            ++cursor;
            ++processed;

            if (!landNFT.exists(landId)) continue;
            address landOwner = landNFT.ownerOf(landId);
            (,, uint256 amount) = _settleLand(landId);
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

        bool completed = cursor > highest;
        if (completed) {
            // No more production can be minted after this point. The ranking's final snapshot
            // is initiated in this same transaction, after every parcel has been credited.
            productionFinalized = true;
            seasonToken.markProductionFinalized();
            address ranking = seasonToken.rankingEngine();
            if (ranking == address(0)) revert RankingEngineNotConfigured();
            IProductionRankingFinalizer(ranking).finalize();
        }

        emit SeasonProductionFinalizationProgress(
            cursor, highest, accountCount, totalMinted, completed
        );
    }

    function _settleLand(uint256 landId)
        internal
        returns (uint256 completeHours, uint256 elapsedSeconds, uint256 amount)
    {
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        uint256 from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        uint256 cutoff = block.timestamp < seasonEnd ? block.timestamp : seasonEnd;
        if (cutoff <= from) return (0, 0, 0);

        elapsedSeconds = cutoff - from;
        completeHours = elapsedSeconds / SECONDS_PER_HOUR;
        uint256 remainderSeconds = elapsedSeconds % SECONDS_PER_HOUR;
        amount = completeHours * tokensPerLandPerHour;

        if (cutoff == seasonEnd) {
            // Final partial hour is accrued pro rata at the exact season end timestamp.
            if (remainderSeconds != 0) {
                amount += Math.mulDiv(tokensPerLandPerHour, remainderSeconds, SECONDS_PER_HOUR);
            }
            lastClaimedAt[landId] = seasonEnd;
        } else if (completeHours != 0) {
            // During phases 1 and 2, only complete hours are claimable.
            lastClaimedAt[landId] = uint64(from + completeHours * SECONDS_PER_HOUR);
        } else {
            elapsedSeconds = 0;
        }
    }

    function pendingProduction(uint256 landId)
        external
        view
        returns (uint256 completeHours, uint256 amount)
    {
        landNFT.ownerOf(landId);
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        uint256 from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        uint256 cutoff = block.timestamp < seasonEnd ? block.timestamp : seasonEnd;
        if (cutoff > from) {
            uint256 elapsedSeconds = cutoff - from;
            completeHours = elapsedSeconds / SECONDS_PER_HOUR;
            uint256 remainderSeconds = elapsedSeconds % SECONDS_PER_HOUR;
            amount = completeHours * tokensPerLandPerHour;
            if (cutoff == seasonEnd && remainderSeconds != 0) {
                amount += Math.mulDiv(tokensPerLandPerHour, remainderSeconds, SECONDS_PER_HOUR);
            }
        }
    }

    function _seasonEnd() internal view returns (uint64 endTime) {
        (,, endTime) = seasonManager.seasons(seasonId);
    }
}
