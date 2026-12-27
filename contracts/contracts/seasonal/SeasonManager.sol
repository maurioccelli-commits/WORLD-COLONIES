// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./SeasonToken.sol";

interface ISeasonRankingEngineConfig {
    function seasonId() external view returns (uint256);
    function seasonManager() external view returns (address);
    function seasonToken() external view returns (address);
}

interface ISeasonEventEngineConfig {
    function seasonManager() external view returns (address);
    function owner() external view returns (address);
}

/// @notice Creates sequential, non-overlapping seasons with configurable whole-day durations.
/// @dev Each season is divided into three equal, timestamp-based gameplay phases.
contract SeasonManager is Ownable {
    uint64 public constant DEFAULT_SEASON_DURATION_DAYS = 15;
    uint64 public constant SECONDS_PER_DAY = 1 days;

    enum SeasonState { None, Scheduled, Active, Ended }
    enum SeasonPhase { NotStarted, Production, ProductionAndAttacks, TotalWar, Ended }

    struct Season {
        address token;
        uint64 startTime;
        uint64 endTime;
    }

    uint256 public seasonCount;
    mapping(uint256 => Season) public seasons;
    mapping(uint256 => address) public eventEngineForSeason;

    error ZeroAddress();
    error InvalidStartTime();
    error InvalidSeasonDuration();
    error SeasonDurationOverflow();
    error SeasonOverlap();
    error UnknownSeason();
    error ConfigurationLocked();
    error RankingEngineAlreadyConfigured();
    error EventEngineAlreadyConfigured();
    error InvalidEventEngine();
    error InvalidModule();
    error InvalidRankingEngine();

    event SeasonCreated(uint256 indexed seasonId, address indexed token, uint64 startTime, uint64 endTime);
    event SeasonRankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event SeasonEventEngineConfigured(uint256 indexed seasonId, address indexed eventEngine);
    event SeasonModuleConfigured(uint256 indexed seasonId, address indexed module, bool canMint, bool canMoveEligible);

    constructor(address initialOwner) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    /// @notice Creates a season with the default 15-day duration.
    function createSeason(string calldata tokenName, string calldata tokenSymbol, uint64 startTime)
        external onlyOwner returns (uint256 seasonId, address tokenAddress)
    {
        return _createSeason(tokenName, tokenSymbol, startTime, DEFAULT_SEASON_DURATION_DAYS);
    }

    /// @notice Creates a season with any positive whole-day duration; its three phases are equal.
    function createSeason(string calldata tokenName, string calldata tokenSymbol, uint64 startTime, uint64 durationDays)
        external onlyOwner returns (uint256 seasonId, address tokenAddress)
    {
        return _createSeason(tokenName, tokenSymbol, startTime, durationDays);
    }

    function _createSeason(string calldata tokenName, string calldata tokenSymbol, uint64 startTime, uint64 durationDays)
        internal returns (uint256 seasonId, address tokenAddress)
    {
        if (durationDays == 0) revert InvalidSeasonDuration();
        if (durationDays > type(uint64).max / SECONDS_PER_DAY) revert SeasonDurationOverflow();
        if (startTime <= block.timestamp) revert InvalidStartTime();
        if (seasonCount != 0 && startTime < seasons[seasonCount].endTime) revert SeasonOverlap();

        uint64 durationSeconds = durationDays * SECONDS_PER_DAY;
        if (startTime > type(uint64).max - durationSeconds) revert SeasonDurationOverflow();

        seasonId = ++seasonCount;
        uint64 endTime = startTime + durationSeconds;
        SeasonToken token = new SeasonToken(address(this), seasonId, tokenName, tokenSymbol);
        tokenAddress = address(token);
        seasons[seasonId] = Season({token: tokenAddress, startTime: startTime, endTime: endTime});
        emit SeasonCreated(seasonId, tokenAddress, startTime, endTime);
    }

    /// @notice Returns the phase for an arbitrary timestamp, including historical timestamps.
    function phaseAt(uint256 seasonId, uint64 timestamp) public view returns (SeasonPhase) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (timestamp < season.startTime) return SeasonPhase.NotStarted;
        if (timestamp >= season.endTime) return SeasonPhase.Ended;
        uint64 phaseDuration = (season.endTime - season.startTime) / 3;
        if (timestamp < season.startTime + phaseDuration) return SeasonPhase.Production;
        if (timestamp < season.startTime + 2 * phaseDuration) return SeasonPhase.ProductionAndAttacks;
        return SeasonPhase.TotalWar;
    }

    /// @notice Returns both phase transition timestamps and the season end.
    function phaseBoundaries(uint256 seasonId)
        external view returns (uint64 phaseOneEnd, uint64 phaseTwoEnd, uint64 seasonEnd)
    {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        uint64 phaseDuration = (season.endTime - season.startTime) / 3;
        phaseOneEnd = season.startTime + phaseDuration;
        phaseTwoEnd = season.startTime + 2 * phaseDuration;
        seasonEnd = season.endTime;
    }

    /// @notice Returns the configured season duration in whole days.
    function durationDaysOf(uint256 seasonId) external view returns (uint64) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        return (season.endTime - season.startTime) / SECONDS_PER_DAY;
    }

    /// @notice Returns the phase at the current block timestamp.
    function currentSeasonPhase(uint256 seasonId) external view returns (SeasonPhase) {
        if (seasons[seasonId].token == address(0)) revert UnknownSeason();
        return phaseAt(seasonId, uint64(block.timestamp));
    }

    function setSeasonModule(uint256 seasonId, address module, bool canMint, bool canMoveEligible) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();
        if (module == address(0) || module.code.length == 0) revert InvalidModule();
        SeasonToken(season.token).setModule(module, canMint, canMoveEligible);
        emit SeasonModuleConfigured(seasonId, module, canMint, canMoveEligible);
    }

    /// @notice Binds the season's immutable event schedule before the season starts.
    function setSeasonEventEngine(uint256 seasonId, address eventEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();
        if (eventEngine == address(0) || eventEngine.code.length == 0) revert InvalidEventEngine();
        ISeasonEventEngineConfig eventConfig = ISeasonEventEngineConfig(eventEngine);
        if (eventConfig.seasonManager() != address(this) || eventConfig.owner() != owner()) revert InvalidEventEngine();
        if (eventEngineForSeason[seasonId] != address(0)) revert EventEngineAlreadyConfigured();
        eventEngineForSeason[seasonId] = eventEngine;
        emit SeasonEventEngineConfigured(seasonId, eventEngine);
    }

    function setSeasonRankingEngine(uint256 seasonId, address rankingEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (rankingEngine.code.length == 0) revert InvalidRankingEngine();
        ISeasonRankingEngineConfig rankingConfig = ISeasonRankingEngineConfig(rankingEngine);
        if (
            rankingConfig.seasonId() != seasonId ||
            rankingConfig.seasonManager() != address(this) ||
            rankingConfig.seasonToken() != season.token
        ) revert InvalidRankingEngine();
        if (SeasonToken(season.token).rankingEngine() != address(0)) revert RankingEngineAlreadyConfigured();
        SeasonToken(season.token).setRankingEngine(rankingEngine);
        emit SeasonRankingEngineConfigured(seasonId, rankingEngine);
    }

    function nextSeasonForSale() external view returns (uint256) {
        uint256 low = 1;
        uint256 high = seasonCount + 1;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (seasons[mid].endTime <= block.timestamp) low = mid + 1;
            else high = mid;
        }
        return low > seasonCount ? 0 : low;
    }

    function isSeasonActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0) && block.timestamp >= season.startTime && block.timestamp < season.endTime;
    }

    function seasonState(uint256 seasonId) external view returns (SeasonState) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) return SeasonState.None;
        if (block.timestamp < season.startTime) return SeasonState.Scheduled;
        if (block.timestamp < season.endTime) return SeasonState.Active;
        return SeasonState.Ended;
    }
}
