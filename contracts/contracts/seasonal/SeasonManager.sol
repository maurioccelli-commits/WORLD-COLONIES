// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./SeasonToken.sol";

/// @notice Creates sequential, non-overlapping seasons with immutable per-season durations.
contract SeasonManager is Ownable {
    uint64 public constant DEFAULT_SEASON_DURATION = 15 days;
    uint64 public constant MIN_SEASON_DURATION = 1 days;
    uint64 public constant MAX_SEASON_DURATION = 90 days;

    enum SeasonState {
        None,
        Scheduled,
        Active,
        Ended
    }

    struct Season {
        address token;
        uint64 startTime;
        uint64 endTime;
    }

    uint256 public seasonCount;
    mapping(uint256 => Season) public seasons;

    error ZeroAddress();
    error InvalidStartTime();
    error InvalidSeasonDuration();
    error SeasonOverlap();
    error UnknownSeason();
    error ConfigurationLocked();
    error RankingEngineAlreadyConfigured();

    event SeasonCreated(
        uint256 indexed seasonId,
        address indexed token,
        uint64 startTime,
        uint64 endTime
    );
    event SeasonRankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event SeasonModuleConfigured(
        uint256 indexed seasonId,
        address indexed module,
        bool canMint,
        bool canMoveEligible
    );

    constructor(address initialOwner) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    /// @notice Creates a season and its unique ERC-20 token.
    /// @dev The next season may be scheduled in advance, but cannot overlap its predecessor.
    /// @notice Creates a season with the default 15-day duration.
    function createSeason(
        string calldata tokenName,
        string calldata tokenSymbol,
        uint64 startTime
    ) external onlyOwner returns (uint256 seasonId, address tokenAddress) {
        return _createSeason(tokenName, tokenSymbol, startTime, DEFAULT_SEASON_DURATION);
    }

    /// @notice Creates a season with an explicitly approved duration (1–90 days).
    function createSeason(
        string calldata tokenName,
        string calldata tokenSymbol,
        uint64 startTime,
        uint64 duration
    ) external onlyOwner returns (uint256 seasonId, address tokenAddress) {
        if (duration < MIN_SEASON_DURATION || duration > MAX_SEASON_DURATION) revert InvalidSeasonDuration();
        return _createSeason(tokenName, tokenSymbol, startTime, duration);
    }

    function _createSeason(
        string calldata tokenName,
        string calldata tokenSymbol,
        uint64 startTime,
        uint64 duration
    ) internal returns (uint256 seasonId, address tokenAddress) {
        if (startTime <= block.timestamp) revert InvalidStartTime();
        if (seasonCount != 0) {
            Season storage previous = seasons[seasonCount];
            if (startTime < previous.endTime) revert SeasonOverlap();
        }
        seasonId = ++seasonCount;
        uint64 endTime = startTime + duration;
        SeasonToken token = new SeasonToken(address(this), seasonId, tokenName, tokenSymbol);
        tokenAddress = address(token);
        seasons[seasonId] = Season({token: tokenAddress, startTime: startTime, endTime: endTime});
        emit SeasonCreated(seasonId, tokenAddress, startTime, endTime);
    }

    /// @notice Configures production/combat modules before the season starts.
    function setSeasonModule(
        uint256 seasonId,
        address module,
        bool canMint,
        bool canMoveEligible
    ) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();

        SeasonToken(season.token).setModule(module, canMint, canMoveEligible);
        emit SeasonModuleConfigured(seasonId, module, canMint, canMoveEligible);
    }

    /// @notice Configures the ranking observer before the season opens.
    function setSeasonRankingEngine(uint256 seasonId, address rankingEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (SeasonToken(season.token).rankingEngine() != address(0)) revert RankingEngineAlreadyConfigured();
        SeasonToken(season.token).setRankingEngine(rankingEngine);
        emit SeasonRankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Returns the current season or the next scheduled season for primary-sale prize routing.
    /// @dev Binary search over sequential, non-overlapping seasons; returns zero if none remains open.
    function nextSeasonForSale() external view returns (uint256) {
        uint256 low = 1;
        uint256 high = seasonCount + 1;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (seasons[mid].endTime <= block.timestamp) low = mid + 1;
            else high = mid;
        }
        if (low > seasonCount) return 0;
        return low;
    }

    function isSeasonActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && block.timestamp >= season.startTime
            && block.timestamp < season.endTime;
    }

    function seasonState(uint256 seasonId) external view returns (SeasonState) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) return SeasonState.None;
        if (block.timestamp < season.startTime) return SeasonState.Scheduled;
        if (block.timestamp < season.endTime) return SeasonState.Active;
        return SeasonState.Ended;
    }
}
