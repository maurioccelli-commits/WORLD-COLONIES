// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./SeasonToken.sol";

/// @notice Creates sequential seasons with a 3-day presale and 15-day productive period.
contract SeasonManager is Ownable {
    uint64 public constant PRESALE_DURATION = 3 days;
    uint64 public constant PREPARATION_DURATION = 5 days;
    uint64 public constant CONFLICT_DURATION = 5 days;
    uint64 public constant TOTAL_WAR_DURATION = 5 days;
    uint64 public constant SEASON_DURATION = 15 days;
    uint64 public constant COMBAT_DURATION = CONFLICT_DURATION + TOTAL_WAR_DURATION;

    enum SeasonState {
        None,
        Scheduled,
        Presale,
        Preparation,
        Conflict,
        TotalWar,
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
    error InsufficientPresaleNotice();
    error SeasonOverlap();
    error UnknownSeason();
    error ConfigurationLocked();
    error RankingEngineAlreadyConfigured();

    event SeasonCreated(
        uint256 indexed seasonId,
        address indexed token,
        uint64 presaleStartTime,
        uint64 startTime,
        uint64 combatStartTime,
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
    /// @dev A full 72-hour presale must be schedulable before startTime.
    function createSeason(
        string calldata tokenName,
        string calldata tokenSymbol,
        uint64 startTime
    ) external onlyOwner returns (uint256 seasonId, address tokenAddress) {
        if (startTime <= block.timestamp) revert InvalidStartTime();
        if (startTime < block.timestamp + PRESALE_DURATION) revert InsufficientPresaleNotice();

        if (seasonCount != 0) {
            Season storage previous = seasons[seasonCount];
            if (startTime < previous.endTime + PRESALE_DURATION) revert SeasonOverlap();
        }

        seasonId = ++seasonCount;
        uint64 endTime = startTime + SEASON_DURATION;

        SeasonToken token = new SeasonToken(address(this), seasonId, tokenName, tokenSymbol);
        tokenAddress = address(token);

        seasons[seasonId] = Season({token: tokenAddress, startTime: startTime, endTime: endTime});

        emit SeasonCreated(
            seasonId,
            tokenAddress,
            startTime - PRESALE_DURATION,
            startTime,
            startTime + PREPARATION_DURATION,
            endTime
        );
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

    /// @notice Configures the ranking observer before the season starts.
    function setSeasonRankingEngine(uint256 seasonId, address rankingEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (SeasonToken(season.token).rankingEngine() != address(0)) revert RankingEngineAlreadyConfigured();
        SeasonToken(season.token).setRankingEngine(rankingEngine);
        emit SeasonRankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Returns a season only while its exact 72-hour presale window is open.
    /// @dev The next presale starts only after the previous season closes and a three-day inter-season pause ends.
    function nextSeasonForSale() external view returns (uint256) {
        uint256 low = 1;
        uint256 high = seasonCount + 1;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (seasons[mid].startTime <= block.timestamp) low = mid + 1;
            else high = mid;
        }

        // The most recently started season remains purchasable throughout Preparation,
        // even when a later season has already been scheduled.
        if (low > 1) {
            uint256 currentId = low - 1;
            Season storage current = seasons[currentId];
            if (
                block.timestamp >= current.startTime &&
                block.timestamp < uint256(current.startTime) + PREPARATION_DURATION
            ) return currentId;
        }

        if (low > seasonCount) return 0;
        Season storage candidate = seasons[low];
        uint256 presaleStart = uint256(candidate.startTime) - PRESALE_DURATION;
        if (block.timestamp < presaleStart || block.timestamp >= candidate.startTime) return 0;
        return low;
    }

    /// @notice Authorizes the per-season level-up module to burn upgrade payments.
    function setSeasonBurner(uint256 seasonId, address burner, bool enabled) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.startTime) revert ConfigurationLocked();
        SeasonToken(season.token).setBurner(burner, enabled);
    }

    function isPresaleOpen(uint256 seasonId) public view returns (bool) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) return false;
        return block.timestamp >= uint256(season.startTime) - PRESALE_DURATION
            && block.timestamp < season.startTime;
    }

    function isSeasonActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && block.timestamp >= season.startTime
            && block.timestamp < season.endTime;
    }

    function isCombatActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && block.timestamp >= uint256(season.startTime) + PREPARATION_DURATION
            && block.timestamp < season.endTime;
    }

    /// @notice Claims are open during Preparation and Conflict, and closed during Total War.
    function isClaimActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && block.timestamp >= season.startTime
            && block.timestamp < uint256(season.startTime) + PREPARATION_DURATION + CONFLICT_DURATION;
    }

    function seasonState(uint256 seasonId) external view returns (SeasonState) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) return SeasonState.None;
        if (block.timestamp < uint256(season.startTime) - PRESALE_DURATION) return SeasonState.Scheduled;
        if (block.timestamp < season.startTime) return SeasonState.Presale;
        if (block.timestamp < uint256(season.startTime) + PREPARATION_DURATION) {
            return SeasonState.Preparation;
        }
        if (block.timestamp < uint256(season.startTime) + PREPARATION_DURATION + CONFLICT_DURATION) {
            return SeasonState.Conflict;
        }
        if (block.timestamp < season.endTime) return SeasonState.TotalWar;
        return SeasonState.Ended;
    }
}
