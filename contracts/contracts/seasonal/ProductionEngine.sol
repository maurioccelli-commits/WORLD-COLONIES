// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IProductionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function exists(uint256 landId) external view returns (bool);
    function mintedAt(uint256 tokenId) external view returns (uint64);
    function existingLandIdsLength() external view returns (uint256);
    function existingLandIdAt(uint256 index) external view returns (uint16);
    function landCountOf(address account) external view returns (uint256);
    function landIdOfOwnerAt(address account, uint256 index) external view returns (uint16);
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

interface IProductionSeasonManager {
    function owner() external view returns (address);
    function seasons(uint256 seasonId)
        external view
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
    function mintEligibleForProductionAt(address account, uint256 amount, uint64 scoreTimestamp) external;
    function mintEligibleForTheft(address account, uint256 amount) external;
    function combatControllers(address account) external view returns (bool);
    function markProductionFinalized() external;
}

interface IProductionLiquidityFinalizer {
    function finalizeSeasonSales() external;
}

interface IProductionProgression {
    function landNFT() external view returns (address);
    function seasonId() external view returns (uint256);
    function levelOf(uint256 landId) external view returns (uint8);
    function productionMultiplierBpsOf(uint256 landId) external view returns (uint256);
}

/// @notice Accrues production per parcel. Each parcel has an independent three-hour claim cooldown.
contract ProductionEngine is ReentrancyGuard {
    uint256 public constant SECONDS_PER_HOUR = 1 hours;
    uint256 public constant CLAIM_INTERVAL = 3 hours;
    uint256 public constant MAX_LAND_IDS_PER_FINALIZATION = 100;
    uint256 public constant MAX_LAND_IDS_PER_CLAIM = 100;
    uint256 public constant PRODUCTION_DENOMINATOR = SECONDS_PER_HOUR * 10_000 * 10_000;
    uint256 public constant MAX_PRODUCTION_MULTIPLIER_BPS = 100_000;
    uint256 public constant MAX_SPECIALIZATION_BPS = 12_500;
    uint256 public constant MAX_LEVEL_MULTIPLIER = 512;

    IProductionLand public immutable landNFT;
    IProductionSeasonManager public immutable seasonManager;
    IProductionSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;
    uint256 public immutable tokensPerLandPerHour;
    uint64 public immutable seasonStartTime;
    uint64 public immutable seasonEndTime;
    IProductionProgression public landProgression;
    bool public progressionConfigured;

    mapping(uint256 => uint64) public lastAccruedAt;
    mapping(uint256 => uint256) public productionRemainderNumerator;
    mapping(uint256 => uint256) public pendingProductionOf;
    mapping(uint256 => uint64) public lastClaimAt;

    uint256 public finalizationCursor = 1;
    uint256 public finalizationMaxIndex;
    bool public finalizationSnapshotTaken;
    bool public productionFinalized;
    IProductionLiquidityFinalizer public liquidityManager;
    bool public liquidityManagerConfigured;

    error ZeroAddress();
    error InvalidRate();
    error InvalidSeason();
    error ProgressionAlreadyConfigured();
    error ProgressionNotConfigured();
    error OnlyLandProgression();
    error InvalidProgression();
    error ClaimCooldown();
    error NoOwnedLands();
    error NothingToClaim();
    error ClaimsPausedDuringTotalWar();
    error ClaimsClosedAfterSeason();
    error SeasonNotStarted();
    error CombatSettlementUnavailable();
    error NotCombatController();
    error NotLandOwner();
    error InvalidLootAmount();
    error SeasonNotEnded();
    error ProductionAlreadyFinalized();
    error InvalidFinalizationBatch();
    error UseClaimBatch();
    error ModulePaused();
    error InvalidLiquidityManager();
    error LiquidityManagerAlreadyConfigured();

    event LandProgressionConfigured(address indexed progression);
    event LiquidityManagerConfigured(address indexed liquidityManager);
    event ProductionClaimed(
        address indexed owner,
        uint256 indexed seasonId,
        uint256[] landIds,
        uint256 tokensMinted,
        uint64 claimedAt
    );
    event ProductionAccrued(uint256 indexed landId, address indexed owner, uint256 amount, uint256 pendingTotal);
    event LandCheckpointed(uint256 indexed landId, uint64 checkpointAt, uint256 accruedAmount);
    event ProductionStolen(
        uint256 indexed landId,
        address indexed previousOwner,
        address indexed attacker,
        uint256 amount,
        uint256 pendingRemaining
    );
    event SeasonProductionFinalizationProgress(
        uint256 nextArrayIndex,
        uint256 finalizationMaxIndex,
        uint256 accountsCredited,
        uint256 tokensMinted,
        bool completed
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
        uint256 maximumFactor = maximumWeightedSeconds * MAX_LEVEL_MULTIPLIER * MAX_SPECIALIZATION_BPS;
        if (rate_ > (type(uint256).max - (PRODUCTION_DENOMINATOR - 1)) / maximumFactor) revert InvalidRate();

        landNFT = IProductionLand(landNFT_);
        seasonManager = IProductionSeasonManager(seasonManager_);
        seasonToken = IProductionSeasonToken(tokenAddress);
        seasonId = seasonId_;
        tokensPerLandPerHour = rate_;
        seasonStartTime = startTime;
        seasonEndTime = endTime;
    }

    /// @notice One-time binding to the season's level/specialization module.
    function setLandProgression(address progression_) external {
        if (msg.sender != seasonManager.owner()) revert InvalidProgression();
        if (progressionConfigured) revert ProgressionAlreadyConfigured();
        if (block.timestamp >= seasonStartTime) revert InvalidProgression();
        if (progression_ == address(0) || progression_.code.length == 0) revert InvalidProgression();
        IProductionProgression candidate = IProductionProgression(progression_);
        if (candidate.landNFT() != address(landNFT) || candidate.seasonId() != seasonId) revert InvalidProgression();
        landProgression = candidate;
        progressionConfigured = true;
        emit LandProgressionConfigured(progression_);
    }

    /// @notice Binds the season liquidity manager before the season starts.
    function setLiquidityManager(address manager_) external {
        if (msg.sender != seasonManager.owner()) revert InvalidLiquidityManager();
        if (liquidityManagerConfigured || block.timestamp >= seasonStartTime) revert LiquidityManagerAlreadyConfigured();
        if (manager_ == address(0) || manager_.code.length == 0) revert InvalidLiquidityManager();
        liquidityManager = IProductionLiquidityFinalizer(manager_);
        liquidityManagerConfigured = true;
        emit LiquidityManagerConfigured(manager_);
    }

    /// @notice Checkpoints production immediately before a parcel level or specialization changes.
    /// @dev Called only by the configured LandProgression contract; uses the exact second to avoid retroactive upgrades.
    function checkpointLand(uint256 landId) external nonReentrant {
        if (!progressionConfigured || msg.sender != address(landProgression)) revert OnlyLandProgression();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        uint64 checkpointAt = uint64(block.timestamp);
        uint256 accrued = _accrueLandExact(landId, checkpointAt);
        emit LandCheckpointed(landId, checkpointAt, accrued);
    }

    /// @notice Claims one parcel after its independent three-hour cooldown.
    function claimLand(uint256 landId) external nonReentrant {
        _requireClaimsOpen();
        if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
        _requireLandCooldown(landId);
        uint256 amount = _claimLand(landId);
        if (amount == 0) revert NothingToClaim();
        seasonToken.mintEligibleForProduction(msg.sender, amount);
        uint256[] memory ids = new uint256[](1);
        ids[0] = landId;
        emit ProductionClaimed(msg.sender, seasonId, ids, amount, uint64(block.timestamp));
    }

    /// @notice Claims all owned parcels whose individual cooldown has elapsed; parcels still cooling down are skipped.
    function claimAllEligible() public nonReentrant {
        _requireClaimsOpen();
        uint256 count = landNFT.landCountOf(msg.sender);
        if (count == 0) revert NoOwnedLands();
        // Prevent direct callers from attempting an unbounded wallet-wide loop.
        // The MiniKit client implements "claim all" by submitting bounded batches.
        if (count > MAX_LAND_IDS_PER_CLAIM) revert UseClaimBatch();
        uint256[] memory ids = new uint256[](count);
        uint256 claimedCount;
        uint256 totalTokens;
        uint64 cutoff = _currentCutoff();
        for (uint256 i; i < count; ++i) {
            uint256 landId = uint256(landNFT.landIdOfOwnerAt(msg.sender, i));
            if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
            if (!_landCooldownElapsed(landId)) continue;
            uint256 amount = _claimLandAt(landId, cutoff);
            if (amount == 0) continue;
            ids[claimedCount++] = landId;
            totalTokens += amount;
        }
        if (totalTokens == 0) revert NothingToClaim();
        seasonToken.mintEligibleForProduction(msg.sender, totalTokens);
        uint256[] memory claimedIds = new uint256[](claimedCount);
        for (uint256 i; i < claimedCount; ++i) claimedIds[i] = ids[i];
        emit ProductionClaimed(msg.sender, seasonId, claimedIds, totalTokens, uint64(block.timestamp));
    }

    /// @notice Claims a user-selected batch of 1-100 parcels. Every parcel must belong to the caller and be eligible.
    function claimBatch(uint256[] calldata landIds) external nonReentrant {
        _requireClaimsOpen();
        uint256 length = landIds.length;
        if (length == 0 || length > MAX_LAND_IDS_PER_CLAIM) revert InvalidFinalizationBatch();
        uint256 totalTokens;
        uint64 cutoff = _currentCutoff();
        for (uint256 i; i < length; ++i) {
            uint256 landId = landIds[i];
            if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
            for (uint256 j; j < i; ++j) {
                if (landIds[j] == landId) revert InvalidFinalizationBatch();
            }
            _requireLandCooldown(landId);
            uint256 amount = _claimLandAt(landId, cutoff);
            if (amount == 0) revert NothingToClaim();
            totalTokens += amount;
        }
        seasonToken.mintEligibleForProduction(msg.sender, totalTokens);
        emit ProductionClaimed(msg.sender, seasonId, landIds, totalTokens, uint64(block.timestamp));
    }

    /// @notice Backwards-compatible alias: claims all currently eligible parcels, skipping parcels still cooling down.
    function claimProduction() external {
        claimAllEligible();
    }

    function _requireClaimsOpen() internal view {
        if (!progressionConfigured) revert ProgressionNotConfigured();
        if (!seasonManager.isModuleOperational(seasonId, 2)) revert ModulePaused();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if (phase == 0) revert SeasonNotStarted();
        if (phase == 3) revert ClaimsPausedDuringTotalWar();
        if (phase == 4) revert ClaimsClosedAfterSeason();
        if (productionFinalized) revert ProductionAlreadyFinalized();
    }

    function _landCooldownElapsed(uint256 landId) internal view returns (bool) {
        uint64 previousClaim = lastClaimAt[landId];
        uint256 nextClaimAt = previousClaim == 0
            ? uint256(landNFT.mintedAt(landId)) + CLAIM_INTERVAL
            : uint256(previousClaim) + CLAIM_INTERVAL;
        return block.timestamp >= nextClaimAt;
    }

    function _requireLandCooldown(uint256 landId) internal view {
        if (!_landCooldownElapsed(landId)) revert ClaimCooldown();
    }

    function _claimLand(uint256 landId) internal returns (uint256 amount) {
        return _claimLandAt(landId, _currentCutoff());
    }

    function _claimLandAt(uint256 landId, uint64 cutoff) internal returns (uint256 amount) {
        _accrueLand(landId, cutoff);
        amount = pendingProductionOf[landId];
        if (amount == 0) return 0;
        pendingProductionOf[landId] = 0;
        lastClaimAt[landId] = uint64(block.timestamp);
    }

    /// @notice Accrues a target parcel and returns its currently unclaimed production without paying it.
    /// @dev Multiple attackers can contest the same pending balance sequentially in one global round.
    function settleForCombat(uint256 landId)
        external
        nonReentrant
        returns (address landOwner, uint256 pendingAmount)
    {
        if (!progressionConfigured) revert ProgressionNotConfigured();
        if (!seasonManager.isModuleOperational(seasonId, 2) || !seasonManager.isModuleOperational(seasonId, 3)) revert ModulePaused();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if ((phase != 2 && phase != 3) || !seasonToken.combatControllers(msg.sender)) {
            revert CombatSettlementUnavailable();
        }
        landOwner = landNFT.ownerOf(landId);
        _accrueLand(landId, _currentCutoff());
        pendingAmount = pendingProductionOf[landId];
    }

    /// @notice Transfers a successful theft from the parcel's pending balance to the attacker.
    /// @dev The stolen amount is minted as CLY and ranking eligibility atomically; no wallet balance is taken.
    function stealPendingProduction(
        uint256 landId,
        address expectedOwner,
        address attacker,
        uint256 amount
    ) external nonReentrant {
        if (!seasonToken.combatControllers(msg.sender)) revert NotCombatController();
        if (attacker == address(0) || attacker == expectedOwner || landNFT.ownerOf(landId) != expectedOwner) revert NotLandOwner();
        uint8 phase = seasonManager.currentSeasonPhase(seasonId);
        if (phase != 2 && phase != 3) revert CombatSettlementUnavailable();
        uint256 pending = pendingProductionOf[landId];
        if (amount == 0 || amount > pending) revert InvalidLootAmount();

        pendingProductionOf[landId] = pending - amount;
        seasonToken.mintEligibleForTheft(attacker, amount);
        emit ProductionStolen(landId, expectedOwner, attacker, amount, pending - amount);
    }

    /// @notice Settles every parcel's remaining production after season end, in bounded permissionless batches.
    function finalizeSeason(uint256 maxLandIds) external nonReentrant {
        if (!progressionConfigured) revert ProgressionNotConfigured();
        if (!seasonManager.isModuleOperational(seasonId, 2)) revert ModulePaused();
        if (block.timestamp < seasonEndTime) revert SeasonNotEnded();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        if (maxLandIds == 0 || maxLandIds > MAX_LAND_IDS_PER_FINALIZATION) revert InvalidFinalizationBatch();

        if (!finalizationSnapshotTaken) {
            // The sales cutoff and liquidity remainder are finalized in the same transaction
            // that takes the exact end-of-season production snapshot.
            if (liquidityManagerConfigured) liquidityManager.finalizeSeasonSales();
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

        while (cursor <= snapshotMax && processed < maxLandIds) {
            uint256 landId = uint256(landNFT.existingLandIdAt(cursor - 1));
            ++cursor;
            ++processed;
            address landOwner = landNFT.ownerOf(landId);
            _accrueLand(landId, seasonEndTime);
            uint256 amount = pendingProductionOf[landId];
            if (amount == 0) continue;
            pendingProductionOf[landId] = 0;

            uint256 accountIndex;
            while (accountIndex < accountCount && accounts[accountIndex] != landOwner) ++accountIndex;
            if (accountIndex == accountCount) {
                accounts[accountCount] = landOwner;
                ++accountCount;
            }
            amounts[accountIndex] += amount;
            totalMinted += amount;
        }

        finalizationCursor = cursor;
        for (uint256 i; i < accountCount; ++i) {
            seasonToken.mintEligibleForProductionAt(accounts[i], amounts[i], seasonEndTime);
        }

        bool completed = cursor > snapshotMax;
        if (completed) {
            productionFinalized = true;
            seasonToken.markProductionFinalized();
        }
        emit SeasonProductionFinalizationProgress(cursor, snapshotMax, accountCount, totalMinted, completed);
    }

    function pendingProduction(uint256 landId)
        external
        view
        returns (uint256 completeHours, uint256 amount)
    {
        landNFT.ownerOf(landId);
        uint64 cutoff = _currentCutoff();
        uint64 from = _accrualStart(landId);
        uint64 settleTo = _settlementCutoff(from, cutoff);
        if (settleTo > from) {
            completeHours = (settleTo - from) / SECONDS_PER_HOUR;
            amount = pendingProductionOf[landId] + _previewAccrued(landId, from, settleTo);
        } else {
            amount = pendingProductionOf[landId];
        }
    }

    function _accrueLand(uint256 landId, uint64 cutoff) internal returns (uint256 accrued) {
        uint64 from = _accrualStart(landId);
        uint64 settleTo = _settlementCutoff(from, cutoff);
        if (settleTo <= from) return 0;
        uint256 nextRemainder;
        (accrued, nextRemainder) = _calculateAccrued(landId, from, settleTo);
        productionRemainderNumerator[landId] = nextRemainder;
        lastAccruedAt[landId] = settleTo;
        if (accrued != 0) {
            pendingProductionOf[landId] += accrued;
            emit ProductionAccrued(landId, landNFT.ownerOf(landId), accrued, pendingProductionOf[landId]);
        }
    }

    function _accrueLandExact(uint256 landId, uint64 cutoff) internal returns (uint256 accrued) {
        uint64 from = _accrualStart(landId);
        if (cutoff <= from) return 0;
        uint256 nextRemainder;
        (accrued, nextRemainder) = _calculateAccrued(landId, from, cutoff);
        productionRemainderNumerator[landId] = nextRemainder;
        lastAccruedAt[landId] = cutoff;
        if (accrued != 0) {
            pendingProductionOf[landId] += accrued;
            emit ProductionAccrued(landId, landNFT.ownerOf(landId), accrued, pendingProductionOf[landId]);
        }
    }

    function _previewAccrued(uint256 landId, uint64 from, uint64 to) internal view returns (uint256 amount) {
        (amount,) = _calculateAccrued(landId, from, to);
    }

    function _calculateAccrued(uint256 landId, uint64 from, uint64 to)
        internal
        view
        returns (uint256 amount, uint256 nextRemainder)
    {
        if (to <= from) return (0, productionRemainderNumerator[landId]);
        uint256 weightedSeconds = _weightedProductionSeconds(from, to);
        uint8 level = landProgression.levelOf(landId);
        if (level == 0 || level > 10) revert InvalidRate();
        uint256 levelMultiplier = uint256(1) << (level - 1);
        uint256 specializationBps = landProgression.productionMultiplierBpsOf(landId);
        if (specializationBps < 10_000 || specializationBps > MAX_SPECIALIZATION_BPS) revert InvalidRate();
        uint256 numerator =
            tokensPerLandPerHour * levelMultiplier * weightedSeconds * specializationBps +
            productionRemainderNumerator[landId];
        amount = numerator / PRODUCTION_DENOMINATOR;
        nextRemainder = numerator % PRODUCTION_DENOMINATOR;
    }

    function _settlementCutoff(uint64 from, uint64 cutoff) internal pure returns (uint64) {
        // Production accrues continuously; do not round gameplay settlement down to full hours.
        return cutoff > from ? cutoff : from;
    }

    function _accrualStart(uint256 landId) internal view returns (uint64 from) {
        from = lastAccruedAt[landId];
        if (from == 0) {
            from = landNFT.mintedAt(landId);
            if (from < seasonStartTime) from = seasonStartTime;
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

    function _currentCutoff() internal view returns (uint64) {
        return block.timestamp < seasonEndTime ? uint64(block.timestamp) : seasonEndTime;
    }
}
