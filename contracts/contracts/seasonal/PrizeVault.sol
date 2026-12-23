// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IPrizeSeasonManager {
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IPrizeRanking {
    function seasonId() external view returns (uint256);
    function seasonManager() external view returns (address);
    function seasonEnd() external view returns (uint64);
    function maxWinners() external view returns (uint8);
    function finalized() external view returns (bool);
    function finalize() external;
    function winnerCount() external view returns (uint256);
    function winnerAt(uint256 rank) external view returns (address account, uint256 score);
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
    mapping(uint256 => mapping(address => uint256)) public prizeAmount;
    mapping(uint256 => mapping(address => bool)) public prizeClaimed;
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
    error OnlyRankingEngine();
    error SeasonNotEnded();
    error SeasonAlreadyEnded();
    error RankingNotConfigured();
    error TooManyWinners();
    error SeasonAlreadyFinalized();
    error NoPrize();
    error AlreadyClaimed();

    event SaleAuthorizationChanged(address indexed sale, bool authorized);
    event RankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event PrizeScheduleConfigured(uint256 indexed seasonId, uint256 positions);
    event PrizeDepositRecorded(uint256 indexed seasonId, address indexed sale, uint256 amount);
    event SeasonPrizesFinalized(uint256 indexed seasonId, uint256 winnerCount, uint256 allocatedAmount);
    event PrizeClaimed(uint256 indexed seasonId, address indexed winner, uint256 amount);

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
        return tokenAddress != address(0)
            && block.timestamp < endTime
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
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (
            tokenAddress == address(0)
                || ranking.seasonId() != seasonId
                || ranking.seasonManager() != address(seasonManager)
                || ranking.seasonEnd() != endTime
        ) revert InvalidRankingEngine();
        if (scheduleConfigured[seasonId] && _prizeSchedule[seasonId].length < ranking.maxWinners()) revert InvalidSchedule();
        rankingEngineOf[seasonId] = rankingEngine;
        emit RankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Fixes the per-position prize schedule before the season starts.
    /// @dev The sum may be below 100%; vacant positions and the unallocated remainder stay in the vault.
    function setPrizeSchedule(uint256 seasonId, uint16[] calldata sharesBps) external onlyOwner {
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

    /// @notice Finalizes the configured ranking and fixes each winner's WLD claim.
    function finalizeSeason(uint256 seasonId) external {
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (block.timestamp < endTime) revert SeasonNotEnded();
        if (seasonFinalized[seasonId]) revert SeasonAlreadyFinalized();

        address rankingAddress = rankingEngineOf[seasonId];
        if (rankingAddress == address(0) || !scheduleConfigured[seasonId]) revert RankingNotConfigured();

        IPrizeRanking ranking = IPrizeRanking(rankingAddress);
        if (!ranking.finalized()) ranking.finalize();

        uint256 count = ranking.winnerCount();
        uint256 pool = prizePool[seasonId];
        uint256 allocated;
        uint256 i;
        uint256 scheduleLength = _prizeSchedule[seasonId].length;
        while (i < count && i < scheduleLength) {
            (, uint256 groupScore) = ranking.winnerAt(i);
            uint256 groupEnd = i + 1;
            while (groupEnd < count) {
                (, uint256 nextScore) = ranking.winnerAt(groupEnd);
                if (nextScore != groupScore) break;
                ++groupEnd;
            }

            allocated += _allocateTieGroup(seasonId, pool, ranking, i, groupEnd);
            i = groupEnd;
        }

        seasonFinalized[seasonId] = true;
        emit SeasonPrizesFinalized(seasonId, count, allocated);
    }

    function claimPrize(uint256 seasonId) external nonReentrant {
        if (!seasonFinalized[seasonId]) revert SeasonNotEnded();
        if (prizeClaimed[seasonId][msg.sender]) revert AlreadyClaimed();
        uint256 amount = prizeAmount[seasonId][msg.sender];
        if (amount == 0) revert NoPrize();

        prizeClaimed[seasonId][msg.sender] = true;
        totalAccounted -= amount;
        wld.safeTransfer(msg.sender, amount);
        emit PrizeClaimed(seasonId, msg.sender, amount);
    }

    function prizeScheduleLength(uint256 seasonId) external view returns (uint256) {
        return _prizeSchedule[seasonId].length;
    }

    function prizeShareBps(uint256 seasonId, uint256 position) external view returns (uint16) {
        return _prizeSchedule[seasonId][position];
    }

    function _allocateTieGroup(
        uint256 seasonId,
        uint256 pool,
        IPrizeRanking ranking,
        uint256 groupStart,
        uint256 groupEnd
    ) internal returns (uint256 allocated) {
        uint256 pooledShareBps;
        uint256 scheduleLength = _prizeSchedule[seasonId].length;
        uint256 paidPositionsEnd = groupEnd < scheduleLength ? groupEnd : scheduleLength;
        for (uint256 position = groupStart; position < paidPositionsEnd; ++position) {
            pooledShareBps += _prizeSchedule[seasonId][position];
        }

        // A tie group receives the sum of its occupied position shares, split
        // equally among every tied player (including a tie extending past #30).
        uint256 perWinner = ((pool * pooledShareBps) / BPS) / (groupEnd - groupStart);
        for (uint256 winnerIndex = groupStart; winnerIndex < groupEnd; ++winnerIndex) {
            (address winner,) = ranking.winnerAt(winnerIndex);
            prizeAmount[seasonId][winner] = perWinner;
            allocated += perWinner;
        }
    }

    function _approvedPrizeShareBps(uint256 position) internal pure returns (uint16) {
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
        revert InvalidSchedule();
    }

    function _requireBeforeSeasonStart(uint256 seasonId) internal view {
        (address tokenAddress, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (block.timestamp >= startTime) revert ConfigurationLocked();
    }
}
