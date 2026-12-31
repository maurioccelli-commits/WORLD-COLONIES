// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IPrizeSeasonManager {
    function owner() external view returns (address);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
}

interface IPrizeSeasonToken {
    function productionFinalized() external view returns (bool);
}

interface IPrizeRanking {
    function seasonId() external view returns (uint256);
    function seasonManager() external view returns (address);
    function seasonEnd() external view returns (uint64);
    function maxWinners() external view returns (uint8);
    function finalized() external view returns (bool);
    function continueFinalization(uint256 maxEntries) external;
    function winnerCount() external view returns (uint256);
    function winnerAt(uint256 rank) external view returns (address account, uint256 score);
}

/// @notice Non-custodial-policy prize vault: deposits are season-tagged and only recorded winners can claim.
contract PrizeVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_POSITIONS = 100;
    uint256 public constant MAX_PROCESS_BATCH = 100;
    uint256 public constant PRIZE_CLAIM_WINDOW = 30 days;

    struct AllocationState {
        uint256 nextGroupStart;
        uint256 scanCursor;
        uint256 groupScore;
        uint256 groupCount;
        uint256 groupEnd;
        uint256 payoutCursor;
        uint256 perWinner;
        uint256 allocated;
        bool groupReady;
    }

    IERC20 public immutable wld;
    IPrizeSeasonManager public immutable seasonManager;

    mapping(address => bool) public authorizedSales;
    mapping(uint256 => address) public rankingEngineOf;
    mapping(uint256 => bool) public scheduleConfigured;
    mapping(uint256 => uint16[]) private _prizeSchedule;
    mapping(uint256 => uint256) public prizePool;
    mapping(uint256 => bool) public seasonFinalized;
    mapping(uint256 => uint64) public finalizedAt;
    mapping(uint256 => uint256) public claimedAmount;
    mapping(uint256 => bool) public expiredPrizesSwept;
    mapping(uint256 => mapping(address => uint256)) public prizeAmount;
    mapping(uint256 => mapping(address => bool)) public prizeClaimed;
    mapping(uint256 => AllocationState) private _allocation;
    uint256 public totalAccounted;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidAmount();
    error OnlyAuthorizedSale();
    error InsufficientUnaccountedBalance();
    error ConfigurationLocked();
    error RankingAlreadyConfigured();
    error InvalidRankingEngine();
    error ScheduleAlreadyConfigured();
    error InvalidSchedule();
    error AdminOwnerMismatch();
    error OnlyRankingEngine();
    error SeasonNotEnded();
    error ProductionNotFinalized();
    error SeasonAlreadyEnded();
    error RankingNotConfigured();
    error SeasonAlreadyFinalized();
    error NoPrize();
    error AlreadyClaimed();
    error InvalidBatchSize();
    error ModulePaused();
    error ClaimWindowExpired();
    error PrizesAlreadySwept();

    event SaleAuthorizationChanged(address indexed sale, bool authorized);
    event RankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event PrizeScheduleConfigured(uint256 indexed seasonId, uint256 positions);
    event PrizeDepositRecorded(uint256 indexed seasonId, address indexed sale, uint256 amount);
    event SeasonPrizesFinalized(uint256 indexed seasonId, uint256 winnerCount, uint256 allocatedAmount);
    event SeasonFinalizationProgress(uint256 indexed seasonId, uint256 rankingWinnerCount, bool rankingComplete, uint256 allocationCursor, bool complete);
    event PrizeClaimed(uint256 indexed seasonId, address indexed winner, uint256 amount);
    event AdminPrizeClaimed(uint256 indexed seasonId, address indexed administrator, address indexed winner, uint256 amount);
    event ExpiredPrizesAssignedToAdmin(uint256 indexed seasonId, address indexed administrator, uint256 amount);

    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    constructor(address initialOwner, address wld_, address seasonManager_)
        Ownable(initialOwner)
    {
        if (initialOwner == address(0) || wld_ == address(0) || seasonManager_ == address(0)) {
            revert ZeroAddress();
        }
        wld = IERC20(wld_);
        seasonManager = IPrizeSeasonManager(seasonManager_);
        if (seasonManager.owner() != initialOwner) revert AdminOwnerMismatch();
    }

    function isSeasonConfigured(uint256 seasonId) external view returns (bool) {
        (address tokenAddress,,) = seasonManager.seasons(seasonId);
        return tokenAddress != address(0);
    }

    function isSeasonReady(uint256 seasonId) external view returns (bool) {
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        return tokenAddress != address(0)
            && block.timestamp < endTime
            && rankingEngineOf[seasonId] != address(0)
            && scheduleConfigured[seasonId]
            && !seasonFinalized[seasonId];
    }

    function setSaleAuthorization(address sale, bool authorized) external onlySeasonAdmin {
        if (sale == address(0)) revert ZeroAddress();
        authorizedSales[sale] = authorized;
        emit SaleAuthorizationChanged(sale, authorized);
    }

    function setRankingEngine(uint256 seasonId, address rankingEngine) external onlySeasonAdmin {
        _requireBeforeSeasonStart(seasonId);
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (rankingEngineOf[seasonId] != address(0)) revert RankingAlreadyConfigured();
        IPrizeRanking ranking = IPrizeRanking(rankingEngine);
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (
            tokenAddress == address(0)
                || ranking.seasonId() != seasonId
                || ranking.seasonManager() != address(seasonManager)
                || ranking.seasonEnd() != endTime
                || ranking.maxWinners() != MAX_POSITIONS
        ) revert InvalidRankingEngine();
        if (scheduleConfigured[seasonId] && _prizeSchedule[seasonId].length < ranking.maxWinners()) revert InvalidSchedule();
        rankingEngineOf[seasonId] = rankingEngine;
        emit RankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Fixes the per-position prize schedule before the season starts.
    /// @dev Occupied position weights are normalized across the actual winner count.
    function setPrizeSchedule(uint256 seasonId, uint16[] calldata sharesBps) external onlySeasonAdmin {
        _requireBeforeSeasonStart(seasonId);
        if (scheduleConfigured[seasonId]) revert ScheduleAlreadyConfigured();
        if (sharesBps.length != MAX_POSITIONS) revert InvalidSchedule();
        address rankingAddress = rankingEngineOf[seasonId];
        if (rankingAddress != address(0) && sharesBps.length < IPrizeRanking(rankingAddress).maxWinners()) {
            revert InvalidSchedule();
        }

        uint256 sum;
        for (uint256 i; i < sharesBps.length; ++i) {
            if (sharesBps[i] != _approvedPrizeShareBps(i)) revert InvalidSchedule();
            sum += sharesBps[i];
            _prizeSchedule[seasonId].push(sharesBps[i]);
        }
        if (sum != BPS) revert InvalidSchedule();

        scheduleConfigured[seasonId] = true;
        emit PrizeScheduleConfigured(seasonId, sharesBps.length);
    }

    /// @notice Records WLD already transferred by an authorized primary-sale contract.
    function recordDeposit(uint256 seasonId, uint256 amount) external {
        if (!authorizedSales[msg.sender]) revert OnlyAuthorizedSale();
        if (amount == 0) revert InvalidAmount();
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (block.timestamp >= endTime || seasonFinalized[seasonId]) revert SeasonAlreadyEnded();
        if (!this.isSeasonReady(seasonId)) revert RankingNotConfigured();
        if (wld.balanceOf(address(this)) < totalAccounted + amount) {
            revert InsufficientUnaccountedBalance();
        }
        totalAccounted += amount;
        prizePool[seasonId] += amount;
        emit PrizeDepositRecorded(seasonId, msg.sender, amount);
    }

    /// @notice Advances ranking finalization and prize allocation by one bounded batch.
    /// @dev Repeat this call until seasonFinalized(seasonId) becomes true. No wallet-count cap is imposed.
    function finalizeSeason(uint256 seasonId) external {
        _processSeasonFinalization(seasonId, MAX_PROCESS_BATCH);
    }

    function processSeasonFinalization(uint256 seasonId, uint256 maxSteps) external {
        _processSeasonFinalization(seasonId, maxSteps);
    }

    function _processSeasonFinalization(uint256 seasonId, uint256 maxSteps) internal {
        if (!seasonManager.isModuleOperational(seasonId, 6)) revert ModulePaused();
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (block.timestamp < endTime) revert SeasonNotEnded();
        if (!IPrizeSeasonToken(tokenAddress).productionFinalized()) revert ProductionNotFinalized();
        if (seasonFinalized[seasonId]) revert SeasonAlreadyFinalized();
        if (maxSteps == 0 || maxSteps > MAX_PROCESS_BATCH) revert InvalidBatchSize();

        address rankingAddress = rankingEngineOf[seasonId];
        if (rankingAddress == address(0) || !scheduleConfigured[seasonId]) revert RankingNotConfigured();

        IPrizeRanking ranking = IPrizeRanking(rankingAddress);
        if (!ranking.finalized()) {
            ranking.continueFinalization(maxSteps);
            if (!ranking.finalized()) {
                emit SeasonFinalizationProgress(seasonId, ranking.winnerCount(), false, 0, false);
                return;
            }
        }

        AllocationState storage state = _allocation[seasonId];
        uint256 count = ranking.winnerCount();
        uint256 totalWeight = count == 0 ? BPS : _occupiedPrizeWeight(seasonId, count);
        uint256 steps;

        while (
            steps < maxSteps &&
            state.nextGroupStart < count &&
            state.nextGroupStart < MAX_POSITIONS
        ) {
            if (!state.groupReady) {
                (uint256 scanned, bool groupComplete) = _scanAndPrepareGroup(
                    seasonId,
                    ranking,
                    state,
                    count,
                    maxSteps - steps,
                    totalWeight
                );
                steps += scanned;
                if (!groupComplete) break;
            }

            uint256 paid = _payPreparedGroup(seasonId, ranking, state, maxSteps - steps);
            steps += paid;
            if (state.payoutCursor < state.groupEnd) break;

            state.nextGroupStart = state.groupEnd;
            state.groupCount = 0;
            state.groupReady = false;
        }

        bool complete = state.nextGroupStart >= count || state.nextGroupStart >= MAX_POSITIONS;
        if (complete) {
            seasonFinalized[seasonId] = true;
            finalizedAt[seasonId] = endTime;
            emit SeasonPrizesFinalized(seasonId, count, state.allocated);
        }
        emit SeasonFinalizationProgress(seasonId, count, true, state.nextGroupStart, complete);
    }

    function _scanAndPrepareGroup(
        uint256 seasonId,
        IPrizeRanking ranking,
        AllocationState storage state,
        uint256 count,
        uint256 maxSteps,
        uint256 totalWeight
    ) internal returns (uint256 processed, bool groupComplete) {
        if (state.groupCount == 0) {
            (, state.groupScore) = ranking.winnerAt(state.nextGroupStart);
            state.scanCursor = state.nextGroupStart;
        }

        while (state.scanCursor < count && processed < maxSteps) {
            (, uint256 score) = ranking.winnerAt(state.scanCursor);
            if (score != state.groupScore) break;
            ++state.groupCount;
            ++state.scanCursor;
            ++processed;
        }

        groupComplete = state.scanCursor == count;
        if (!groupComplete) {
            (, uint256 nextScore) = ranking.winnerAt(state.scanCursor);
            groupComplete = nextScore != state.groupScore;
        }
        if (!groupComplete) return (processed, false);

        state.groupEnd = state.scanCursor;
        uint256 paidPositionsEnd = state.groupEnd < MAX_POSITIONS
            ? state.groupEnd
            : MAX_POSITIONS;
        _prepareGroupAllocation(seasonId, state, paidPositionsEnd, totalWeight);
        state.payoutCursor = state.nextGroupStart;
        state.groupReady = true;
    }

    function _prepareGroupAllocation(
        uint256 seasonId,
        AllocationState storage state,
        uint256 paidPositionsEnd,
        uint256 totalWeight
    ) internal {
        uint256 groupBudget = _groupPrizeBudget(
            seasonId,
            state.nextGroupStart,
            paidPositionsEnd,
            totalWeight
        );
        // Winners tied across occupied ranks split their normalized group budget equally; integer residue remains accounted in the vault.
        state.perWinner = groupBudget / state.groupCount;
    }

    function _groupPrizeBudget(uint256 seasonId, uint256 groupStart, uint256 groupEnd, uint256 totalWeight)
        internal
        view
        returns (uint256)
    {
        uint256 sharesBefore;
        for (uint256 position; position < groupStart && position < MAX_POSITIONS; ++position) {
            sharesBefore += _prizeSchedule[seasonId][position];
        }
        uint256 sharesAfter = sharesBefore;
        for (uint256 position = groupStart; position < groupEnd; ++position) {
            sharesAfter += _prizeSchedule[seasonId][position];
        }

        // Normalize occupied rank weights so the actual winner set receives the full pool.
        return Math.mulDiv(prizePool[seasonId], sharesAfter, totalWeight)
            - Math.mulDiv(prizePool[seasonId], sharesBefore, totalWeight);
    }

    function _payPreparedGroup(
        uint256 seasonId,
        IPrizeRanking ranking,
        AllocationState storage state,
        uint256 maxSteps
    ) internal returns (uint256 processed) {
        while (state.payoutCursor < state.groupEnd && processed < maxSteps) {
            (address winner,) = ranking.winnerAt(state.payoutCursor);
            uint256 amount = state.perWinner;
            prizeAmount[seasonId][winner] += amount;
            state.allocated += amount;
            ++state.payoutCursor;
            ++processed;
        }
    }

    function allocationProgress(uint256 seasonId)
        external
        view
        returns (
            uint256 nextGroupStart,
            uint256 scanCursor,
            uint256 payoutCursor,
            bool groupReady,
            bool complete
        )
    {
        AllocationState storage state = _allocation[seasonId];
        return (
            state.nextGroupStart,
            state.scanCursor,
            state.payoutCursor,
            state.groupReady,
            seasonFinalized[seasonId]
        );
    }

    function claimPrize(uint256 seasonId) external nonReentrant {
        if (!seasonManager.isModuleOperational(seasonId, 7)) revert ModulePaused();
        if (!seasonFinalized[seasonId]) revert SeasonNotEnded();
        if (expiredPrizesSwept[seasonId] || block.timestamp > uint256(finalizedAt[seasonId]) + PRIZE_CLAIM_WINDOW) revert ClaimWindowExpired();
        if (prizeClaimed[seasonId][msg.sender]) revert AlreadyClaimed();
        uint256 amount = prizeAmount[seasonId][msg.sender];
        if (amount == 0) revert NoPrize();

        prizeClaimed[seasonId][msg.sender] = true;
        claimedAmount[seasonId] += amount;
        totalAccounted -= amount;
        wld.safeTransfer(msg.sender, amount);
        emit PrizeClaimed(seasonId, msg.sender, amount);
    }

    /// @notice Emergency fallback: pays only an already-allocated winner after season finalization.
    /// @dev Does not let the owner change winners or amounts; claimed state and accounting are shared with claimPrize.
    function claimPrizeFor(uint256 seasonId, address winner) external onlySeasonAdmin nonReentrant {
        if (!seasonManager.isModuleOperational(seasonId, 7)) revert ModulePaused();
        if (!seasonFinalized[seasonId]) revert SeasonNotEnded();
        if (expiredPrizesSwept[seasonId] || block.timestamp > uint256(finalizedAt[seasonId]) + PRIZE_CLAIM_WINDOW) revert ClaimWindowExpired();
        if (winner == address(0)) revert ZeroAddress();
        if (prizeClaimed[seasonId][winner]) revert AlreadyClaimed();
        uint256 amount = prizeAmount[seasonId][winner];
        if (amount == 0) revert NoPrize();

        prizeClaimed[seasonId][winner] = true;
        claimedAmount[seasonId] += amount;
        totalAccounted -= amount;
        wld.safeTransfer(winner, amount);
        emit PrizeClaimed(seasonId, winner, amount);
        emit AdminPrizeClaimed(seasonId, msg.sender, winner, amount);
    }

    /// @notice Assigns all unpaid and unallocated prize-pool funds to administration 30 days after season close.
    function sweepExpiredPrizes(uint256 seasonId) external nonReentrant {
        if (!seasonFinalized[seasonId]) revert SeasonNotEnded();
        if (expiredPrizesSwept[seasonId]) revert PrizesAlreadySwept();
        if (block.timestamp <= uint256(finalizedAt[seasonId]) + PRIZE_CLAIM_WINDOW) revert ClaimWindowExpired();
        expiredPrizesSwept[seasonId] = true;
        uint256 unclaimed = prizePool[seasonId] - claimedAmount[seasonId];
        if (unclaimed != 0) {
            totalAccounted -= unclaimed;
            address administrator = seasonManager.owner();
            wld.safeTransfer(administrator, unclaimed);
            emit ExpiredPrizesAssignedToAdmin(seasonId, administrator, unclaimed);
        }
    }

    function prizeScheduleLength(uint256 seasonId) external view returns (uint256) {
        return _prizeSchedule[seasonId].length;
    }

    function prizeShareBps(uint256 seasonId, uint256 position) external view returns (uint16) {
        return _prizeSchedule[seasonId][position];
    }

    function _occupiedPrizeWeight(uint256 seasonId, uint256 winnerCount) internal view returns (uint256 totalWeight) {
        uint256 occupied = winnerCount < MAX_POSITIONS ? winnerCount : MAX_POSITIONS;
        for (uint256 position; position < occupied; ++position) {
            totalWeight += _prizeSchedule[seasonId][position];
        }
    }

    function _approvedPrizeShareBps(uint256 position) internal pure returns (uint16) {
        if (position == 0) return 1500;
        if (position == 1) return 1000;
        if (position == 2) return 700;
        if (position == 3) return 500;
        if (position == 4) return 400;
        if (position == 5) return 350;
        if (position == 6) return 300;
        if (position == 7) return 250;
        if (position == 8) return 200;
        if (position == 9) return 150;
        if (position < 30) return 100;
        if (position < 50) return 50;
        if (position < 100) return 33;
        revert InvalidSchedule();
    }

    function _requireBeforeSeasonStart(uint256 seasonId) internal view {
        (address tokenAddress, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (block.timestamp >= startTime) revert ConfigurationLocked();
    }
}
