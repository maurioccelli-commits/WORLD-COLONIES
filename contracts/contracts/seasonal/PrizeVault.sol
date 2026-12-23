// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IPrizeSeasonManager {
    function gameTimestamp() external view returns (uint64);
    function realSeasonEndTimestamp(uint256 seasonId) external view returns (uint64);
    function isGamePaused() external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IPrizeRanking {
    function seasonId() external view returns (uint256);
    function maxWinners() external view returns (uint8);
    function finalized() external view returns (bool);
    function finalize() external;
    function winnerCount() external view returns (uint256);
    function winnerAt(uint256 rank) external view returns (address account, uint256 score);
    function cutoffTieStartRank() external view returns (uint256);
    function cutoffTieCount() external view returns (uint256);
    function isCutoffTieMember(address account) external view returns (bool);
}

/// @notice Non-custodial-policy prize vault: deposits are season-tagged and only recorded winners can claim.
contract PrizeVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_POSITIONS = 30;

    IERC20 public immutable wld;
    IPrizeSeasonManager public immutable seasonManager;

    mapping(address => bool) public authorizedSales;
    mapping(uint256 => address) public rankingEngineOf;
    mapping(uint256 => bool) public scheduleConfigured;
    mapping(uint256 => uint16[]) private _prizeSchedule;
    mapping(uint256 => uint256) public prizePool;
    mapping(uint256 => bool) public seasonFinalized;
    mapping(uint256 => uint64) public claimDeadline;
    mapping(uint256 => uint256) public claimedPrizeAmount;
    mapping(uint256 => bool) public expiredPrizesSwept;
    mapping(uint256 => mapping(address => uint256)) public prizeAmount;
    mapping(uint256 => uint256) public cutoffTiePrizePerWinner;
    mapping(uint256 => mapping(address => bool)) public prizeClaimed;
    uint256 public totalAccounted;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidAmount();
    error OnlyAuthorizedSale();
    error InsufficientUnaccountedBalance();
    error ConfigurationLocked();
    error RankingAlreadyConfigured();
    error ScheduleAlreadyConfigured();
    error InvalidSchedule();
    error OnlyRankingEngine();
    error SeasonNotEnded();
    error SeasonAlreadyEnded();
    error RankingNotConfigured();
    error TooManyWinners();
    error SeasonAlreadyFinalized();
    error NoPrize();
    error AlreadyClaimed();
    error ClaimPeriodExpired();
    error ClaimPeriodNotExpired();
    error ExpiredPrizesAlreadySwept();
    error GamePaused();

    event SaleAuthorizationChanged(address indexed sale, bool authorized);
    event RankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event PrizeScheduleConfigured(uint256 indexed seasonId, uint256 positions);
    event PrizeDepositRecorded(uint256 indexed seasonId, address indexed sale, uint256 amount);
    event SeasonPrizesFinalized(uint256 indexed seasonId, uint256 winnerCount, uint256 allocatedAmount);
    event PrizeClaimed(uint256 indexed seasonId, address indexed winner, uint256 amount);
    event ExpiredPrizesSwept(uint256 indexed seasonId, address indexed recipient, uint256 amount);

    constructor(address initialOwner, address wld_, address seasonManager_)
        Ownable(initialOwner)
    {
        if (initialOwner == address(0) || wld_ == address(0) || seasonManager_ == address(0)) {
            revert ZeroAddress();
        }
        wld = IERC20(wld_);
        seasonManager = IPrizeSeasonManager(seasonManager_);
    }

    function isSeasonConfigured(uint256 seasonId) external view returns (bool) {
        (address tokenAddress,,) = seasonManager.seasons(seasonId);
        return tokenAddress != address(0);
    }

    function isSeasonReady(uint256 seasonId) external view returns (bool) {
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        return !seasonManager.isGamePaused()
            && tokenAddress != address(0)
            && seasonManager.gameTimestamp() < endTime
            && rankingEngineOf[seasonId] != address(0)
            && scheduleConfigured[seasonId]
            && !seasonFinalized[seasonId];
    }

    function setSaleAuthorization(address sale, bool authorized) external onlyOwner {
        if (sale == address(0)) revert ZeroAddress();
        authorizedSales[sale] = authorized;
        emit SaleAuthorizationChanged(sale, authorized);
    }

    function setRankingEngine(uint256 seasonId, address rankingEngine) external onlyOwner {
        _requireBeforeSeasonStart(seasonId);
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (rankingEngineOf[seasonId] != address(0)) revert RankingAlreadyConfigured();
        IPrizeRanking ranking = IPrizeRanking(rankingEngine);
        if (ranking.seasonId() != seasonId) revert InvalidSeason();
        if (ranking.maxWinners() != MAX_POSITIONS) revert InvalidSchedule();
        if (scheduleConfigured[seasonId] && _prizeSchedule[seasonId].length != MAX_POSITIONS) revert InvalidSchedule();
        rankingEngineOf[seasonId] = rankingEngine;
        emit RankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Fixes the per-position prize schedule before the season starts.
    /// @dev The approved schedule always sums to 100%; positions without eligible winners remain in the vault until expiry.
    function setPrizeSchedule(uint256 seasonId, uint16[] calldata sharesBps) external onlyOwner {
        _requireBeforeSeasonStart(seasonId);
        if (scheduleConfigured[seasonId]) revert ScheduleAlreadyConfigured();
        if (sharesBps.length != MAX_POSITIONS) revert InvalidSchedule();
        address rankingAddress = rankingEngineOf[seasonId];
        if (rankingAddress != address(0) && IPrizeRanking(rankingAddress).maxWinners() != MAX_POSITIONS) {
            revert InvalidSchedule();
        }

        for (uint256 i; i < MAX_POSITIONS; ++i) {
            if (sharesBps[i] != _approvedPrizeShare(i)) revert InvalidSchedule();
            _prizeSchedule[seasonId].push(sharesBps[i]);
        }

        scheduleConfigured[seasonId] = true;
        emit PrizeScheduleConfigured(seasonId, sharesBps.length);
    }

    /// @notice Records WLD already transferred by an authorized primary-sale contract.
    function recordDeposit(uint256 seasonId, uint256 amount) external {
        if (!authorizedSales[msg.sender]) revert OnlyAuthorizedSale();
        if (amount == 0) revert InvalidAmount();
        if (seasonManager.isGamePaused()) revert GamePaused();
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (seasonManager.gameTimestamp() >= endTime || seasonFinalized[seasonId]) revert SeasonAlreadyEnded();
        if (!this.isSeasonReady(seasonId)) revert RankingNotConfigured();
        if (wld.balanceOf(address(this)) < totalAccounted + amount) {
            revert InsufficientUnaccountedBalance();
        }
        totalAccounted += amount;
        prizePool[seasonId] += amount;
        emit PrizeDepositRecorded(seasonId, msg.sender, amount);
    }

    /// @notice Finalizes the configured ranking and fixes each winner's WLD claim.
    function finalizeSeason(uint256 seasonId) external {
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        // Finalizing awards must remain possible during a pause because the 30-day claim clock is real time.
        if (seasonManager.gameTimestamp() < endTime) revert SeasonNotEnded();
        if (seasonFinalized[seasonId]) revert SeasonAlreadyFinalized();

        address rankingAddress = rankingEngineOf[seasonId];
        if (rankingAddress == address(0) || !scheduleConfigured[seasonId]) revert RankingNotConfigured();

        IPrizeRanking ranking = IPrizeRanking(rankingAddress);
        if (!ranking.finalized()) ranking.finalize();

        uint256 count = ranking.winnerCount();
        if (count > _prizeSchedule[seasonId].length) revert TooManyWinners();

        uint256 pool = prizePool[seasonId];
        uint256 cutoffStart = count == 0 ? 0 : ranking.cutoffTieStartRank();
        uint256 allocated = _allocatePreCutoffGroups(seasonId, ranking, cutoffStart, pool);
        uint256 eligibleWinnerCount = cutoffStart;
        if (count != 0) {
            (uint256 cutoffAllocated, uint256 cutoffWinners) =
                _allocateCutoffTie(seasonId, ranking, cutoffStart, count, pool);
            allocated += cutoffAllocated;
            eligibleWinnerCount += cutoffWinners;
        }

        seasonFinalized[seasonId] = true;
        claimDeadline[seasonId] = uint64(uint256(seasonManager.realSeasonEndTimestamp(seasonId)) + 30 days);
        emit SeasonPrizesFinalized(seasonId, eligibleWinnerCount, allocated);
    }

    function _allocatePreCutoffGroups(
        uint256 seasonId,
        IPrizeRanking ranking,
        uint256 cutoffStart,
        uint256 pool
    ) internal returns (uint256 allocated) {
        uint256 i;
        while (i < cutoffStart) {
            (uint256 groupEnd, uint256 groupShareBps) =
                _findTiedGroup(seasonId, ranking, i, cutoffStart);
            allocated += _allocateTiedGroup(seasonId, ranking, i, groupEnd, groupShareBps, pool);
            i = groupEnd;
        }
    }

    function _allocateCutoffTie(
        uint256 seasonId,
        IPrizeRanking ranking,
        uint256 cutoffStart,
        uint256 count,
        uint256 pool
    ) internal returns (uint256 allocated, uint256 winnerCount) {
        uint256 shareBps;
        for (uint256 i = cutoffStart; i < count; ++i) {
            shareBps += _prizeSchedule[seasonId][i];
        }
        uint256 tiedCount = ranking.cutoffTieCount();
        uint256 amountPerWinner = ((pool * shareBps) / BPS) / tiedCount;
        cutoffTiePrizePerWinner[seasonId] = amountPerWinner;
        for (uint256 i = cutoffStart; i < count; ++i) {
            (address winner,) = ranking.winnerAt(i);
            prizeAmount[seasonId][winner] = amountPerWinner;
        }
        allocated = amountPerWinner * tiedCount;
        winnerCount = tiedCount;
    }

    function _findTiedGroup(
        uint256 seasonId,
        IPrizeRanking ranking,
        uint256 start,
        uint256 count
    ) internal view returns (uint256 groupEnd, uint256 groupShareBps) {
        (, uint256 score) = ranking.winnerAt(start);
        groupEnd = start + 1;
        groupShareBps = _prizeSchedule[seasonId][start];
        while (groupEnd < count) {
            (, uint256 nextScore) = ranking.winnerAt(groupEnd);
            if (nextScore != score) break;
            groupShareBps += _prizeSchedule[seasonId][groupEnd];
            groupEnd += 1;
        }
    }

    function _allocateTiedGroup(
        uint256 seasonId,
        IPrizeRanking ranking,
        uint256 start,
        uint256 groupEnd,
        uint256 groupShareBps,
        uint256 pool
    ) internal returns (uint256 allocated) {
        uint256 groupSize = groupEnd - start;
        uint256 amountPerWinner = ((pool * groupShareBps) / BPS) / groupSize;
        for (uint256 i = start; i < groupEnd; ++i) {
            (address winner,) = ranking.winnerAt(i);
            prizeAmount[seasonId][winner] = amountPerWinner;
            allocated += amountPerWinner;
        }
    }

    function claimPrize(uint256 seasonId) external nonReentrant {
        if (!seasonFinalized[seasonId]) revert SeasonNotEnded();
        if (block.timestamp > claimDeadline[seasonId]) revert ClaimPeriodExpired();
        if (prizeClaimed[seasonId][msg.sender]) revert AlreadyClaimed();
        uint256 amount = prizeAmount[seasonId][msg.sender];
        if (amount == 0) {
            address rankingAddress = rankingEngineOf[seasonId];
            if (rankingAddress != address(0) && IPrizeRanking(rankingAddress).isCutoffTieMember(msg.sender)) {
                amount = cutoffTiePrizePerWinner[seasonId];
            }
        }
        if (amount == 0) revert NoPrize();

        prizeClaimed[seasonId][msg.sender] = true;
        claimedPrizeAmount[seasonId] += amount;
        totalAccounted -= amount;
        wld.safeTransfer(msg.sender, amount);
        emit PrizeClaimed(seasonId, msg.sender, amount);
    }

    /// @notice After the 30-day claim window, the owner may dispose of all unclaimed and vacant prize funds.
    function sweepExpiredPrizes(uint256 seasonId, address recipient) external onlyOwner nonReentrant {
        if (!seasonFinalized[seasonId]) revert SeasonNotEnded();
        if (block.timestamp <= claimDeadline[seasonId]) revert ClaimPeriodNotExpired();
        if (expiredPrizesSwept[seasonId]) revert ExpiredPrizesAlreadySwept();
        if (recipient == address(0)) revert ZeroAddress();

        uint256 remaining = prizePool[seasonId] - claimedPrizeAmount[seasonId];
        expiredPrizesSwept[seasonId] = true;
        totalAccounted -= remaining;
        if (remaining != 0) wld.safeTransfer(recipient, remaining);
        emit ExpiredPrizesSwept(seasonId, recipient, remaining);
    }

    function prizeScheduleLength(uint256 seasonId) external view returns (uint256) {
        return _prizeSchedule[seasonId].length;
    }

    function prizeShareBps(uint256 seasonId, uint256 position) external view returns (uint16) {
        return _prizeSchedule[seasonId][position];
    }

    function _approvedPrizeShare(uint256 position) internal pure returns (uint16) {
        if (position == 0) return 2000;
        if (position == 1) return 1500;
        if (position == 2) return 1000;
        if (position == 3) return 800;
        if (position == 4) return 700;
        if (position == 5) return 600;
        if (position == 6) return 500;
        if (position == 7) return 400;
        if (position == 8) return 300;
        if (position == 9) return 200;
        if (position < 20) return 150;
        if (position < 30) return 50;
        return 0;
    }

    function _requireBeforeSeasonStart(uint256 seasonId) internal view {
        (address tokenAddress, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (seasonManager.gameTimestamp() >= startTime) revert ConfigurationLocked();
    }
}
